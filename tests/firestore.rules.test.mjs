import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
let env;
const claims = (uid) => ({ email: `${uid}@example.com`, email_verified: true, name: uid, picture: null, firebase: { sign_in_provider: 'google.com' } });
const profile = uid => ({ uid, email: `${uid}@example.com`, displayName: uid, photoURL: null, role: 'user', updatedAt: '2026-11-01' });
const post = uid => ({ authorUid: uid, username: uid, photoURL: null, title: 'Question', preview: 'Please explain this concept', likes: 0, comments: 0, deleted: false, createdAt: '2026-11-01' });
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-orangeelixers', firestore: { rules: readFileSync('admin-portal/firestore.rules', 'utf8') } }); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore(); await setDoc(doc(db, 'users', 'alice'), profile('alice')); await setDoc(doc(db, 'users', 'bob'), profile('bob'));
  await setDoc(doc(db, 'forum_posts', 'question'), post('alice'));
  await setDoc(doc(db, 'forum_posts', 'question', 'likes', 'bob'), { uid: 'bob' });
}); });
const client = uid => env.authenticatedContext(uid, claims(uid)).firestore();
test('students can read own profile, update own blocked_users, and cannot write users directly', async () => {
  const db = client('alice');
  await assertSucceeds(getDoc(doc(db, 'users', 'alice')));
  await assertSucceeds(setDoc(doc(db, 'users', 'alice', 'blocked_users', 'bob'), { blocked: true, username: 'Bob', tag: 'ab12' }));
  for (const update of [{ updatedAt: 'today' }, { role: 'owner' }, { isAdmin: true }, { blockedUntil: null }, { displayName: 'Someone else' }]) {
    await assertFails(updateDoc(doc(db, 'users', 'alice'), update));
  }
  await assertFails(deleteDoc(doc(db, 'users', 'alice')));
  await assertFails(getDoc(doc(db, 'users', 'bob'))); await assertFails(getDocs(collection(db, 'users')));
});
test('new Google user cannot create a users record or staff record from a client', async () => {
  const db = client('new');
  await assertFails(setDoc(doc(db, 'users', 'new'), { ...profile('new'), role: 'admin' }));
  await assertFails(setDoc(doc(db, 'users', 'new'), profile('new')));
  await assertFails(setDoc(doc(db, 'staff', 'new'), { role: 'owner' }));
});
test('legacy admin flags and even staff membership cannot write privileged data from a client', async () => {
  await env.withSecurityRulesDisabled(async ctx => { await updateDoc(doc(ctx.firestore(), 'users', 'alice'), { role: 'owner', isAdmin: true }); await setDoc(doc(ctx.firestore(), 'staff', 'alice'), { role: 'owner' }); });
  const db = client('alice'); await assertFails(setDoc(doc(db, 'courses', 'new'), { title: 'Unauthorized' }));
  await assertFails(updateDoc(doc(db, 'users', 'bob'), { isBlockedIndefinitely: true })); await assertFails(setDoc(doc(db, 'admin_audit', 'fake'), { action: 'fake' }));
});
test('direct client forum, comment, report, rate_limit, and sandbox_tester writes are denied', async () => {
  const db = client('alice');
  await assertFails(setDoc(doc(db, 'forum_posts', 'forged'), { ...post('alice'), createdAt: '9999' }));
  await assertFails(updateDoc(doc(db, 'forum_posts', 'question'), { title: 'Edited directly' }));
  await assertFails(deleteDoc(doc(db, 'forum_posts', 'question')));
  await assertFails(setDoc(doc(db, 'forum_posts', 'question', 'comments', 'c1'), { authorUid: 'alice', text: 'Direct', createdAt: 'now' }));
  await assertFails(setDoc(doc(db, 'reports', 'fake'), { type: 'post', postId: 'question', targetId: 'question', reason: 'frame', status: 'open' }));
  await assertFails(getDoc(doc(db, 'rate_limits', 'alice')));
  await assertFails(setDoc(doc(db, 'sandbox_testers', 'alice'), { allowed: true }));
});
test('likes subcollection allows reading only own like marker and denies client writes', async () => {
  const bob = client('bob');
  const alice = client('alice');
  await assertSucceeds(getDoc(doc(bob, 'forum_posts', 'question', 'likes', 'bob')));
  await assertFails(getDoc(doc(alice, 'forum_posts', 'question', 'likes', 'bob')));
  await assertFails(setDoc(doc(alice, 'forum_posts', 'question', 'likes', 'alice'), { uid: 'alice' }));
});
test('users can read notifications and mark them read, but cannot create or rewrite notifications', async () => {
  await env.withSecurityRulesDisabled(async ctx => setDoc(doc(ctx.firestore(), 'users', 'alice', 'notifications', 'one'), { message: 'Reply', read: false }));
  const db = client('alice'); await assertSucceeds(updateDoc(doc(db, 'users', 'alice', 'notifications', 'one'), { read: true }));
  await assertFails(updateDoc(doc(db, 'users', 'alice', 'notifications', 'one'), { message: 'Changed' }));
  await assertFails(setDoc(doc(db, 'users', 'bob', 'notifications', 'spam'), { message: 'Spam' }));
});
test('raw course media and self-issued enrollments, purchases and progress are inaccessible', async () => {
  await env.withSecurityRulesDisabled(async ctx => setDoc(doc(ctx.firestore(), 'courses', 'paid'), { title: 'Paid course', modules: [{ videoUrl: 'https://private.example.com/video' }] }));
  const db = client('alice');
  await assertFails(getDoc(doc(db, 'courses', 'paid'))); await assertFails(getDocs(collection(db, 'courses')));
  await assertFails(setDoc(doc(db, 'users', 'alice', 'enrollments', 'paid'), { status: 'active', expiresAt: '2027-01-01' }));
  await assertFails(setDoc(doc(db, 'users', 'alice', 'purchases', 'fake'), { pricePaise: 0, status: 'completed' }));
  await assertFails(setDoc(doc(db, 'users', 'alice', 'user_progress', 'paid'), { completedModuleIds: ['lesson'], updatedAt: 'today' }));
});
