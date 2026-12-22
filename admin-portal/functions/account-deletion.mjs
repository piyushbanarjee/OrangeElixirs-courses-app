import { FieldValue } from 'firebase-admin/firestore';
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
      requireRecent(identity, time);
      const marker = db.doc('account_deletions/' + identity.uid);
      return db.runTransaction(async tx => {
        const request = (await tx.get(marker)).data();
        if (!request) return { deletionCancelled: false };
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

  async function scrubContent(collection, isPost) {
    const authored = await collection.where('authorUid', '==', uid).get();
    const legacy = await Promise.all(emails.map(email => collection.where('authorEmail', '==', email).get()));
    const records = new Map(authored.docs.map(doc => [doc.ref.path, doc]));
    for (const snapshot of legacy) {
      for (const doc of snapshot.docs) {
        if (!doc.data().authorUid) records.set(doc.ref.path, doc);
      }
    }
    const writer = db.bulkWriter();
    const writes = [];
    const del = FieldValue.delete();
    for (const doc of records.values()) {
      if (doc.data().official) continue;
      writes.push(writer.update(doc.ref, {
        authorUid: del, authorEmail: del, username: 'Deleted account', photoURL: null,
        deleted: true, likedBy: [],
        ...(isPost ? { title: 'Deleted post', preview: '', likes: 0 }
          : { text: '', content: del, replyToUsername: del }),
      }));
    }
    await Promise.all([...writes, writer.close()]);

    for (const email of emails) {
      const likes = await collection.where('likedBy', 'array-contains', email).get();
      for (const doc of likes.docs) {
        await db.runTransaction(async tx => {
          const latest = await tx.get(doc.ref);
          if (!latest.exists) return;
          const likedBy = (latest.data().likedBy || []).filter(value => value !== email);
          tx.update(doc.ref, { likedBy, ...(isPost ? { likes: likedBy.length } : {}) });
        });
      }
    }
  }
  await scrubContent(db.collection('forum_posts'), true);
  await scrubContent(db.collectionGroup('comments'), false);

  const likeDocs = await db.collectionGroup('likes').where('uid', '==', uid).get();
  for (const likeDoc of likeDocs.docs) {
    const parentRef = likeDoc.ref.parent.parent;
    await db.runTransaction(async tx => {
      const snap = await tx.get(likeDoc.ref);
      if (!snap.exists) return;
      const parentSnap = parentRef ? await tx.get(parentRef) : null;
      tx.delete(likeDoc.ref);
      if (parentSnap?.exists) {
        tx.update(parentRef, { likes: Math.max(0, (parentSnap.data().likes || 0) - 1) });
      }
    });
  }

  const reports = db.collection('reports');
  const submitted = await reports.where('reporterUid', '==', uid).get();
  const subjectsByUid = await reports.where('reportedUserUid', '==', uid).get();
  const subjectsByEmail = await Promise.all(emails.map(email => reports.where('reportedUserEmail', '==', email).get()));
  const reportWriter = db.bulkWriter();
  const reportWrites = [];
  for (const doc of submitted.docs) {
    reportWrites.push(reportWriter.update(doc.ref, {
      reporterUid: FieldValue.delete(),
      reportedBy: FieldValue.delete(),
      reason: '[Removed by account deletion]',
    }));
  }
  const seenSubjectIds = new Set();
  for (const snapshot of [subjectsByUid, ...subjectsByEmail]) {
    for (const doc of snapshot.docs) {
      if (seenSubjectIds.has(doc.id)) continue;
      seenSubjectIds.add(doc.id);
      reportWrites.push(reportWriter.update(doc.ref, {
        reportedUserUid: FieldValue.delete(),
        reportedUserEmail: FieldValue.delete(),
        reportedUsername: FieldValue.delete(),
        content: '',
      }));
    }
  }
  await Promise.all([...reportWrites, reportWriter.close()]);

  for (const email of emails) {
    const normalized = testerEmail(email);
    if (normalized) await testerGrantRef(db, normalized).delete().catch(() => {});
  }

  await db.doc('rate_limits/' + uid).delete().catch(() => {});
  await db.doc('sandbox_testers/' + uid).delete().catch(() => {});
  await db.recursiveDelete(db.doc('users/' + uid));
  if (account) await auth.deleteUser(uid);
}
