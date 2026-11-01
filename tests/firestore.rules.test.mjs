import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
let env;
const claims = (uid) => ({ email: `${uid}@example.com`, email_verified: true, name: uid, picture: null, firebase: { sign_in_provider: 'google.com' } });
const profile = uid => ({ uid, email: `${uid}@example.com`, displayName: uid, photoURL: null, role: 'user', updatedAt: '2026-11-01' });
const post = uid => ({ authorUid: uid, authorEmail: `${uid}@example.com`, username: uid, photoURL: null, title: 'Question', preview: 'Please explain this concept', likes: 0, likedBy: [], comments: 0, createdAt: '2026-11-01' });
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-orangeelixers', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore(); await setDoc(doc(db, 'users', 'alice'), profile('alice')); await setDoc(doc(db, 'users', 'bob'), profile('bob'));
  await setDoc(doc(db, 'forum_posts', 'question'), post('alice'));
}); });
const client = uid => env.authenticatedContext(uid, claims(uid)).firestore();
test('students may sync Google identity but cannot grant roles, remove bans or read other profiles', async () => {
  const db = client('alice'); await assertSucceeds(updateDoc(doc(db, 'users', 'alice'), { updatedAt: 'today' }));
  for (const update of [{ role: 'owner' }, { isAdmin: true }, { blockedUntil: null }, { displayName: 'Someone else' }]) await assertFails(updateDoc(doc(db, 'users', 'alice'), update));
  await assertFails(getDoc(doc(db, 'users', 'bob'))); await assertFails(getDocs(collection(db, 'users')));
});
test('new Google user cannot create a privileged profile or staff record', async () => {
  const db = client('new'); await assertFails(setDoc(doc(db, 'users', 'new'), { ...profile('new'), role: 'admin' }));
  await assertSucceeds(setDoc(doc(db, 'users', 'new'), profile('new'))); await assertFails(setDoc(doc(db, 'staff', 'new'), { role: 'owner' }));
});
test('legacy admin flags and even staff membership cannot write privileged data from a client', async () => {
  await env.withSecurityRulesDisabled(async ctx => { await updateDoc(doc(ctx.firestore(), 'users', 'alice'), { role: 'owner', isAdmin: true }); await setDoc(doc(ctx.firestore(), 'staff', 'alice'), { role: 'owner' }); });
  const db = client('alice'); await assertFails(setDoc(doc(db, 'courses', 'new'), { title: 'Unauthorized' }));
  await assertFails(updateDoc(doc(db, 'users', 'bob'), { isBlockedIndefinitely: true })); await assertFails(setDoc(doc(db, 'admin_audit', 'fake'), { action: 'fake' }));
});
test('forum authors can edit text, but cannot impersonate official accounts or change ownership', async () => {
  const db = client('alice'); await assertSucceeds(updateDoc(doc(db, 'forum_posts', 'question'), { title: 'Edited question' }));
  for (const update of [{ official: true }, { authorUid: 'bob' }, { username: 'Orange Elixers' }, { comments: 50 }]) await assertFails(updateDoc(doc(db, 'forum_posts', 'question'), update));
  await assertFails(setDoc(doc(db, 'forum_posts', 'fake'), { ...post('alice'), official: true }));
});
test('blocked accounts cannot post, reply, like, or clear their restriction', async () => {
  await env.withSecurityRulesDisabled(async ctx => updateDoc(doc(ctx.firestore(), 'users', 'bob'), { isBlockedIndefinitely: true }));
  const db = client('bob'); await assertFails(setDoc(doc(db, 'forum_posts', 'new'), post('bob')));
  await assertFails(setDoc(doc(db, 'forum_posts', 'question', 'comments', 'new'), { authorUid: 'bob', authorEmail: 'bob@example.com', username: 'bob', photoURL: null, text: 'hello', likedBy: [], createdAt: 'today' }));
  await assertFails(updateDoc(doc(db, 'forum_posts', 'question'), { likes: 1, likedBy: ['bob@example.com'] }));
});
test('likes may change only the current user membership and matching count', async () => {
  const db = client('bob'); await assertFails(updateDoc(doc(db, 'forum_posts', 'question'), { likedBy: ['alice@example.com'], likes: 1 }));
  await assertSucceeds(updateDoc(doc(db, 'forum_posts', 'question'), { likedBy: ['bob@example.com'], likes: 1 }));
  await assertFails(updateDoc(doc(db, 'forum_posts', 'question'), { likedBy: [], likes: 9 }));
  await assertSucceeds(updateDoc(doc(db, 'forum_posts', 'question'), { likedBy: [], likes: 0 }));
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
