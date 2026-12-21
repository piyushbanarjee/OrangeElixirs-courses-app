import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const [projectId] = process.argv.slice(2);
if (!projectId) {
  throw new Error('Usage: node scripts/migrate-forum-emails.mjs FIREBASE_PROJECT_ID');
}

initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore();

const emailToUid = new Map();
const usersSnap = await db.collection('users').get();
for (const doc of usersSnap.docs) {
  const email = doc.data()?.email?.toLowerCase();
  if (email) emailToUid.set(email, doc.id);
}

async function migrateCollection(docs, isPost) {
  let updated = 0;
  for (const docSnap of docs) {
    const data = docSnap.data();
    const del = FieldValue.delete();
    const patch = {};
    if (!data.authorUid && data.authorEmail) {
      const uid = emailToUid.get(data.authorEmail.toLowerCase());
      if (uid) patch.authorUid = uid;
    }
    if ('authorEmail' in data) patch.authorEmail = del;
    if (Array.isArray(data.likedBy)) {
      const likedUids = new Set();
      for (const email of data.likedBy) {
        const uid = typeof email === 'string' ? emailToUid.get(email.toLowerCase()) : null;
        if (uid) likedUids.add(uid);
      }
      for (const uid of likedUids) {
        await docSnap.ref.collection('likes').doc(uid).set({ uid, migratedAt: new Date().toISOString() }, { merge: true });
      }
      if (isPost) patch.likes = Math.max(data.likes || 0, likedUids.size);
      patch.likedBy = del;
    }
    if (Object.keys(patch).length > 0) {
      await docSnap.ref.update(patch);
      updated += 1;
    }
  }
  return updated;
}

const postsSnap = await db.collection('forum_posts').get();
const commentsSnap = await db.collectionGroup('comments').get();
const migratedPosts = await migrateCollection(postsSnap.docs, true);
const migratedComments = await migrateCollection(commentsSnap.docs, false);
console.log(JSON.stringify({ migratedPosts, migratedComments }));
