import { createSign } from 'node:crypto';
import { requireValue } from './domain.mjs';
import { testerEmail, testerGrantRef } from './tester-grants.mjs';

const DAY_MS = 86400000;

export function createAppleTokenManager({
  clientId = process.env.APPLE_CLIENT_ID || '',
  teamId = process.env.APPLE_TEAM_ID || '',
  keyId = process.env.APPLE_KEY_ID || '',
  privateKey = '',
  clientSecret = process.env.APPLE_CLIENT_SECRET || '',
  request = fetch,
  now = Date.now,
} = {}) {
  const normalizedPrivateKey = (typeof privateKey === 'string' ? privateKey : '').replace(/\\n/g, '\n');
  function resolveSecret() {
    if (clientSecret) return clientSecret;
    if (!clientId || !teamId || !keyId || !normalizedPrivateKey) return '';
    const iat = Math.floor(now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({
      iss: teamId,
      iat,
      exp: iat + 300,
      aud: 'https://appleid.apple.com',
      sub: clientId,
    })).toString('base64url');
    const payload = `${header}.${claims}`;
    const signature = createSign('SHA256').update(payload).sign({ key: normalizedPrivateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return `${payload}.${signature}`;
  }

  return {
    configured: Boolean(clientId && (clientSecret || (teamId && keyId && normalizedPrivateKey))),
    async exchangeCode(code) {
      const secret = resolveSecret();
      if (!clientId || !secret || !code) return null;
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        code,
        grant_type: 'authorization_code',
      });
      const response = await request('https://appleid.apple.com/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!response.ok) throw new Error('Apple token exchange failed.');
      const data = await response.json();
      return data?.refresh_token || null;
    },
    async revokeToken(refreshToken) {
      const secret = resolveSecret();
      if (!clientId || !secret || !refreshToken) return false;
      const body = new URLSearchParams({
        client_id: clientId,
        client_secret: secret,
        token: refreshToken,
        token_type_hint: 'refresh_token',
      });
      const response = await request('https://appleid.apple.com/auth/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      if (!response.ok) throw new Error('Apple token revocation failed.');
      return true;
    },
  };
}

export function createDeletionRequests({ db, auth, appleTokens, exchangeAppleCode, now = Date.now }) {
  function requireRecent(identity, time) {
    requireValue(identity.course_reviewer !== true, 'Use your personal account.', 403);
    requireValue(Number.isFinite(identity.auth_time) && identity.auth_time * 1000 <= time + 30000 &&
      time - identity.auth_time * 1000 <= 5 * 60000, 'Sign in again to continue.', 401);
  }

  return {
    async schedule(identity, { appleAuthorizationCode } = {}) {
      const time = now();
      requireRecent(identity, time);
      const { uid } = identity;
      await auth.getUser(uid);
      let appleRefreshToken = null;
      if (typeof appleAuthorizationCode === 'string' && appleAuthorizationCode) {
        const exchange = exchangeAppleCode || (appleTokens?.configured ? appleTokens.exchangeCode : null);
        if (typeof exchange === 'function') {
          appleRefreshToken = await exchange(appleAuthorizationCode);
        }
      }
      const marker = db.doc('account_deletions/' + uid);
      return db.runTransaction(async tx => {
        const [request, staff] = await tx.getAll(marker, db.doc('staff/' + uid));
        requireValue(!staff.exists || staff.data().active === false,
          'Contact support to remove workspace access before deleting this account.', 409);
        const existing = request.data();
        if (existing?.status === 'pending' && existing.deleteAfterMs > time) {
          return { deleteAfter: new Date(existing.deleteAfterMs).toISOString() };
        }
        requireValue(!request.exists, 'This account is already being deleted.', 409);
        const deleteAfterMs = time + 30 * DAY_MS;
        tx.create(marker, {
          status: 'pending',
          requestedAtMs: time,
          authTime: identity.auth_time,
          deleteAfterMs,
          ...(appleRefreshToken ? { appleRefreshToken } : {}),
        });
        return { deleteAfter: new Date(deleteAfterMs).toISOString() };
      });
    },
    async onSignIn(identity) {
      const time = now();
      const marker = db.doc('account_deletions/' + identity.uid);
      return db.runTransaction(async tx => {
        const request = (await tx.get(marker)).data();
        if (!request) return { deletionCancelled: false };
        requireRecent(identity, time);
        requireValue(request.status === 'pending' && request.deleteAfterMs > time, 'This account is being deleted.', 409);
        requireValue(identity.auth_time > request.authTime && identity.auth_time * 1000 >= Math.floor(request.requestedAtMs / 1000) * 1000,
          'Sign out and sign in again to cancel account deletion.', 401);
        tx.delete(marker);
        return { deletionCancelled: true };
      });
    },
  };
}

export async function processDueAccountDeletions({ db, auth, appleTokens, revokeAppleToken, now = Date.now, logger = console }) {
  const due = await db.collection('account_deletions').where('deleteAfterMs', '<=', now()).limit(10).get();
  for (const request of due.docs) {
    const claimed = await db.runTransaction(async tx => {
      const [marker, staff] = await tx.getAll(request.ref, db.doc('staff/' + request.id));
      const latest = marker.data();
      if (!latest || latest.deleteAfterMs > now() ||
          !['pending', 'processing'].includes(latest.status) || latest.leaseUntilMs > now()) return false;
      if (latest.status === 'pending' && staff.exists && staff.data().active !== false) {
        tx.delete(request.ref);
        return false;
      }
      tx.update(request.ref, { status: 'processing', leaseUntilMs: now() + 15 * 60000 });
      return latest;
    });
    if (!claimed) continue;
    try {
      const revoker = revokeAppleToken || (appleTokens?.configured ? appleTokens.revokeToken : null);
      await purgeAccount({ db, auth, uid: request.id, appleRefreshToken: claimed.appleRefreshToken, revokeAppleToken: revoker });
      await request.ref.set({ status: 'completed', completedAtMs: now() });
    } catch (error) {
      logger.error('Scheduled account deletion needs retry', { code: error.code || 'unknown' });
      await request.ref.update({ leaseUntilMs: 0 });
    }
  }
}

async function purgeAccount({ db, auth, uid, appleRefreshToken, revokeAppleToken }) {
  let account = null;
  try {
    account = await auth.getUser(uid);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
  }

  const profileSnap = await db.doc('users/' + uid).get();
  const rawEmails = [
    account?.email,
    ...(account?.providerData || []).map(provider => provider.email),
    profileSnap.data()?.email,
  ].filter(Boolean).map(email => email.toLowerCase());
  const emails = [...new Set(rawEmails)];

  if (appleRefreshToken && typeof revokeAppleToken === 'function') {
    await revokeAppleToken(appleRefreshToken);
  }

  for (const email of emails) {
    const normalized = testerEmail(email);
    if (normalized) await testerGrantRef(db, normalized).delete().catch(() => {});
  }

  await db.doc('rate_limits/' + uid).delete().catch(() => {});
  await db.doc('sandbox_testers/' + uid).delete().catch(() => {});
  await db.recursiveDelete(db.doc('users/' + uid));
  if (account) await auth.deleteUser(uid);
}

const ABANDONED_MIN_AGE_MS = 48 * 60 * 60 * 1000;
const ABANDONED_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const ABANDONED_PAGE_SIZE = 50;

function parsePendingUntil(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export async function cleanupAbandonedAccounts({ db, auth, now = Date.now, pageSize = ABANDONED_PAGE_SIZE, logger = console }) {
  const time = now();
  const minCreatedIso = new Date(time - ABANDONED_MAX_AGE_MS).toISOString();
  const maxCreatedIso = new Date(time - ABANDONED_MIN_AGE_MS).toISOString();
  let deleted = 0;
  let skipped = 0;
  let lastDoc = null;

  while (true) {
    let query = db.collection('users')
      .where('createdAt', '>=', minCreatedIso)
      .where('createdAt', '<=', maxCreatedIso)
      .orderBy('createdAt')
      .limit(pageSize);
    if (lastDoc) query = query.startAfter(lastDoc);
    const snap = await query.get();
    if (snap.empty) break;

    for (const docSnap of snap.docs) {
      const uid = docSnap.id;
      const data = docSnap.data() || {};
      const rawPendingUntilMs = parsePendingUntil(data.pendingUntil);
      const firstSetMs = parsePendingUntil(data.pendingFirstSetAt);
      const pendingUntilMs = firstSetMs > 0
        ? Math.min(rawPendingUntilMs, firstSetMs + 7 * DAY_MS)
        : rawPendingUntilMs;
      if (pendingUntilMs > time) {
        skipped++;
        continue;
      }
      const [staffSnap, reviewSnap, purchaseSnap, enrollmentSnap] = await Promise.all([
        db.doc('staff/' + uid).get(),
        db.doc('review_access/' + uid).get(),
        db.collection(`users/${uid}/purchases`).limit(1).get(),
        db.collection(`users/${uid}/enrollments`).limit(1).get(),
      ]);
      if (
        (staffSnap.exists && staffSnap.data()?.active !== false) ||
        reviewSnap.exists ||
        !purchaseSnap.empty ||
        !enrollmentSnap.empty
      ) {
        skipped++;
        continue;
      }
      try {
        await db.recursiveDelete(db.doc('users/' + uid));
        await db.doc('sandbox_testers/' + uid).delete().catch(() => {});
        try {
          await auth.deleteUser(uid);
        } catch (error) {
          if (error.code !== 'auth/user-not-found') throw error;
        }
        deleted++;
      } catch (error) {
        logger.error('Abandoned account cleanup failed', { uid, code: error.code || 'unknown' });
        skipped++;
      }
    }

    if (snap.docs.length < pageSize) break;
    lastDoc = snap.docs.at(-1);
  }

  return { deleted, skipped };
}
