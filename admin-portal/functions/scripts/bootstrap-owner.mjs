import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const [email, projectId] = process.argv.slice(2);
if (!email || !projectId) throw new Error('Usage: npm run bootstrap-owner -- owner@gmail.com firebase-project-id');
if (process.env.FIRESTORE_EMULATOR_HOST && !projectId.startsWith('demo-')) throw new Error('Use a demo- project when running emulators.');
initializeApp({ credential: applicationDefault(), projectId });
const user = await getAuth().getUserByEmail(email.toLowerCase());
if (!user.emailVerified || !user.providerData.some(p => p.providerId === 'google.com')) throw new Error('The owner must sign in with Google first.');
const db = getFirestore();
await db.runTransaction(async tx => {
  const owners = await tx.get(db.collection('staff').where('role', '==', 'owner').limit(1));
  if (!owners.empty && owners.docs[0].id !== user.uid) throw new Error('An owner already exists. Owner transfer requires a separately reviewed operation.');
  tx.set(db.doc(`staff/${user.uid}`), { role: 'owner', active: true, email: user.email.toLowerCase(), displayName: user.displayName || 'Owner', updatedAt: new Date().toISOString() });
});
console.log('Owner access initialized. Existing users.role/isAdmin fields grant no portal privileges.');
