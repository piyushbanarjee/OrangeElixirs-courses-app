import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const execute = args.includes('--execute');
const projectArg = args.find(arg => !arg.startsWith('--'));
const projectId = projectArg || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;

if (!projectId) {
  console.error('Usage: node scripts/purge-forum-data.mjs <PROJECT_ID> [--execute]');
  process.exit(1);
}

initializeApp({
  credential: applicationDefault(),
  projectId,
});

const db = getFirestore();
const BATCH_SIZE = 400;

async function deleteRefs(refs, label) {
  if (!refs.length) {
    console.log(`${label}: 0 documents`);
    return 0;
  }
  if (!execute) {
    console.log(`[DRY RUN] ${label}: would delete ${refs.length} documents`);
    return refs.length;
  }
  let deleted = 0;
  for (let i = 0; i < refs.length; i += BATCH_SIZE) {
    const chunk = refs.slice(i, i + BATCH_SIZE);
    const batch = db.batch();
    for (const ref of chunk) batch.delete(ref);
    await batch.commit();
    deleted += chunk.length;
  }
  console.log(`${label}: deleted ${deleted} documents`);
  return deleted;
}

async function collectSubcollectionRefs(docRef, collected) {
  const subcollections = await docRef.listCollections();
  for (const sub of subcollections) {
    const snap = await sub.get();
    for (const child of snap.docs) {
      await collectSubcollectionRefs(child.ref, collected);
      collected.push(child.ref);
    }
  }
}

async function run() {
  console.log(`Target project: ${projectId}`);
  console.log(`Mode: ${execute ? 'EXECUTE (PERMANENT DELETE)' : 'DRY RUN (no data will be modified)'}`);

  // 1. forum_posts and all nested subcollections (comments, likes, etc.)
  const forumSnap = await db.collection('forum_posts').get();
  const forumRefs = [];
  for (const doc of forumSnap.docs) {
    await collectSubcollectionRefs(doc.ref, forumRefs);
    forumRefs.push(doc.ref);
  }
  await deleteRefs(forumRefs, 'forum_posts (including subcollections)');

  // 2. reports
  const reportsSnap = await db.collection('reports').get();
  await deleteRefs(reportsSnap.docs.map(d => d.ref), 'reports');

  // 3. users/*/blocked_users (collectionGroup)
  const blockedSnap = await db.collectionGroup('blocked_users').get();
  await deleteRefs(blockedSnap.docs.map(d => d.ref), 'users/*/blocked_users');

  if (!execute) {
    console.log('Dry run complete. Re-run with --execute to permanently delete these documents.');
  } else {
    console.log('Purge complete.');
  }
}

run().catch(error => {
  console.error('Purge failed:', error);
  process.exit(1);
});
