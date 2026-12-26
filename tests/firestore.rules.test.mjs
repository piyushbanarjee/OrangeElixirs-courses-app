import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
let env;
const claims = (uid, overrides = {}) => ({
  email: `${uid}@example.com`,
  email_verified: true,
  name: uid,
  picture: null,
  firebase: { sign_in_provider: 'google.com' },
  ...overrides,
});
const profile = uid => ({ uid, email: `${uid}@example.com`, displayName: uid, photoURL: null, role: 'user', updatedAt: '2026-11-01' });
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-orangeelixers', firestore: { rules: readFileSync('admin-portal/firestore.rules', 'utf8') } }); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore(); await setDoc(doc(db, 'users', 'alice'), profile('alice')); await setDoc(doc(db, 'users', 'bob'), profile('bob'));
}); });
const client = (uid, overrides = {}) => env.authenticatedContext(uid, claims(uid, overrides)).firestore();
test('students can read own profile and cannot write users directly', async () => {
  const db = client('alice');
  await assertSucceeds(getDoc(doc(db, 'users', 'alice')));
  for (const update of [{ updatedAt: 'today' }, { role: 'owner' }, { isAdmin: true }, { displayName: 'Someone else' }]) {
    await assertFails(updateDoc(doc(db, 'users', 'alice'), update));
  }
  await assertFails(deleteDoc(doc(db, 'users', 'alice')));
  await assertFails(getDoc(doc(db, 'users', 'bob'))); await assertFails(getDocs(collection(db, 'users')));
});
test('only verified google.com, apple.com, or reviewer accounts pass sign-in rules', async () => {
  await assertFails(getDoc(doc(client('alice', { email_verified: false }), 'users', 'alice')));
  await assertFails(getDoc(doc(client('alice', { firebase: { sign_in_provider: 'anonymous' } }), 'users', 'alice')));
  await assertFails(getDoc(doc(client('alice', { firebase: { sign_in_provider: 'password' } }), 'users', 'alice')));
  await assertFails(getDoc(doc(client('alice', { course_reviewer: true, firebase: { sign_in_provider: 'password' } }), 'users', 'alice')));
  await assertSucceeds(getDoc(doc(client('alice', { firebase: { sign_in_provider: 'apple.com' } }), 'users', 'alice')));
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'review_access', 'alice'), { courseId: 'course', chapterId: 'ch1', expiresAtMs: Date.now() + 60000 });
  });
  await assertSucceeds(getDoc(doc(client('alice', { course_reviewer: true, firebase: { sign_in_provider: 'password' } }), 'users', 'alice')));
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
  await assertFails(setDoc(doc(db, 'admin_audit', 'fake'), { action: 'fake' }));
  await assertFails(setDoc(doc(db, 'sandbox_testers', 'alice'), { allowed: true }));
});
test('users can read notifications and mark them read, but cannot create or rewrite notifications', async () => {
  await env.withSecurityRulesDisabled(async ctx => setDoc(doc(ctx.firestore(), 'users', 'alice', 'notifications', 'one'), { message: 'Update', read: false }));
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
test('app_content and announcements are signed-in readable, legal versions are public, and all client writes are denied', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const adminDb = ctx.firestore();
    await setDoc(doc(adminDb, 'app_content', 'home'), { title: 'Home', body: 'Welcome' });
    await setDoc(doc(adminDb, 'announcements', 'a1'), { title: 'Notice', body: 'Update', status: 'published' });
    await setDoc(doc(adminDb, 'legal_docs', 'terms'), { latestVersion: 1, draftBody: 'Draft' });
    await setDoc(doc(adminDb, 'legal_docs', 'terms', 'versions', '1'), { type: 'terms', version: 1, title: 'Terms', body: 'Sample' });
    await setDoc(doc(adminDb, 'users', 'alice', 'consents', 'terms'), { type: 'terms', version: 1, acceptedAt: '2026-12-01' });
  });
  const unauth = env.unauthenticatedContext().firestore();
  const alice = client('alice');
  const bob = client('bob');

  await assertFails(getDoc(doc(unauth, 'app_content', 'home')));
  await assertFails(getDoc(doc(unauth, 'announcements', 'a1')));
  await assertFails(getDoc(doc(unauth, 'legal_docs', 'terms')));
  await assertSucceeds(getDoc(doc(unauth, 'legal_docs', 'terms', 'versions', '1')));

  await assertSucceeds(getDoc(doc(alice, 'app_content', 'home')));
  await assertSucceeds(getDoc(doc(alice, 'announcements', 'a1')));
  await assertFails(getDoc(doc(alice, 'legal_docs', 'terms')));
  await assertSucceeds(getDoc(doc(alice, 'legal_docs', 'terms', 'versions', '1')));
  await assertSucceeds(getDoc(doc(alice, 'users', 'alice', 'consents', 'terms')));
  await assertFails(getDoc(doc(bob, 'users', 'alice', 'consents', 'terms')));

  await assertFails(setDoc(doc(alice, 'app_content', 'home'), { title: 'Hack' }));
  await assertFails(setDoc(doc(alice, 'announcements', 'a2'), { title: 'Hack' }));
  await assertFails(setDoc(doc(alice, 'legal_docs', 'terms', 'versions', '2'), { version: 2 }));
  await assertFails(updateDoc(doc(alice, 'legal_docs', 'terms', 'versions', '1'), { body: 'Tampered' }));
  await assertFails(deleteDoc(doc(alice, 'legal_docs', 'terms', 'versions', '1')));
  await assertFails(setDoc(doc(alice, 'users', 'alice', 'consents', 'terms'), { version: 1 }));
});
