import { FieldValue } from 'firebase-admin/firestore';
import { requireValue } from './domain.mjs';
import { testerEmail, testerGrantRef } from './tester-grants.mjs';

const DAY_MS = 86400000;

export function createDeletionRequests({ db, auth, now = Date.now }) {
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
          ...(typeof appleAuthorizationCode === 'string' && appleAuthorizationCode ? { appleAuthorizationCode } : {}),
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

export async function processDueAccountDeletions({ db, auth, revokeAppleToken, now = Date.now, logger = console }) {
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
      await purgeAccount({ db, auth, uid: request.id, appleAuthorizationCode: claimed.appleAuthorizationCode, revokeAppleToken });
      await request.ref.set({ status: 'completed', completedAtMs: now() });
    } catch (error) {
      logger.error('Scheduled account deletion needs retry', { code: error.code || 'unknown' });
      await request.ref.update({ leaseUntilMs: 0 });
    }
  }
}

async function purgeAccount({ db, auth, uid, appleAuthorizationCode, revokeAppleToken }) {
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

  if (appleAuthorizationCode && typeof revokeAppleToken === 'function') {
    await revokeAppleToken(appleAuthorizationCode);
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
      tx.delete(likeDoc.ref);
      if (parentRef && parentRef.parent.id === 'forum_posts') {
        const postSnap = await tx.get(parentRef);
        if (postSnap.exists) {
          tx.update(parentRef, { likes: Math.max(0, (postSnap.data().likes || 0) - 1) });
        }
      }
    });
  }

  const reports = db.collection('reports');
  const submitted = await reports.where('reporterUid', '==', uid).get();
  const subjects = await Promise.all(emails.map(email => reports.where('reportedUserEmail', '==', email).get()));
  const reportWriter = db.bulkWriter();
  const reportWrites = [];
  for (const doc of submitted.docs) {
    reportWrites.push(reportWriter.update(doc.ref, { reporterUid: FieldValue.delete(), reportedBy: FieldValue.delete(), reason: '[Removed by account deletion]' }));
  }
  for (const { docs } of subjects) {
    for (const doc of docs) {
      reportWrites.push(reportWriter.update(doc.ref, { reportedUserEmail: FieldValue.delete(), reportedUsername: FieldValue.delete(), content: '' }));
    }
  }
  await Promise.all([...reportWrites, reportWriter.close()]);

  for (const email of emails) {
    const normalized = testerEmail(email);
    if (normalized) await testerGrantRef(db, normalized).delete().catch(() => {});
  }

  await db.recursiveDelete(db.doc('users/' + uid));
  if (account) await auth.deleteUser(uid);
}
