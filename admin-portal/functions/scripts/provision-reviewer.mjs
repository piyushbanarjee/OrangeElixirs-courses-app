import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { randomBytes } from 'node:crypto';

const [projectId, email, chapterId] = process.argv.slice(2);
const courseId = 'orange-elixirs-course';
if (!projectId || !email || !chapterId) {
  throw new Error('Usage: node scripts/provision-reviewer.mjs PROJECT REVIEWER_EMAIL CHAPTER_ID');
}
initializeApp({ credential: applicationDefault(), projectId });
const auth = getAuth();
const db = getFirestore();
const course = (await db.doc('courses/' + courseId).get()).data();
if (course?.status !== 'published' || !course.modules?.some(chapter => chapter.id === chapterId && chapter.pdfUrl)) {
  throw new Error('Select a published PDF chapter before granting reviewer access.');
}
const password = randomBytes(24).toString('base64url');
const account = await auth.createUser({
  email, password, emailVerified: true, displayName: 'Store Reviewer', disabled: true,
});
try {
  await auth.setCustomUserClaims(account.uid, { course_reviewer: true });
  await db.runTransaction(async tx => {
    tx.create(db.doc('review_access/' + account.uid), {
      courseId, chapterId, expiresAtMs: Date.now() + 30 * 86400000,
    });
    tx.create(db.doc('users/' + account.uid), {
      uid: account.uid, email: account.email.toLowerCase(), displayName: 'Store Reviewer',
      photoURL: null, role: 'user', updatedAt: new Date().toISOString(),
    });
  });
  await auth.updateUser(account.uid, { disabled: false });
} catch (error) {
  await Promise.allSettled([
    db.doc('review_access/' + account.uid).delete(),
    db.doc('users/' + account.uid).delete(),
    auth.deleteUser(account.uid),
  ]);
  throw error;
}
console.log(JSON.stringify({ email: account.email, password }, null, 2));
