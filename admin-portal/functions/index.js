import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { processDueAccountDeletions } from './account-deletion.mjs';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { createApi } from './api.mjs';
import { createChapterStorage } from './chapter-storage.mjs';
import { handleReplyCreated } from './notifications.mjs';
import { createStudentApi } from './student-api.mjs';
import { createPurchaseWebhook } from './purchase-webhook.mjs';

initializeApp();
const db = getFirestore();
const extraOrigins = defineString('ADMIN_ALLOWED_ORIGINS', { default: '' });

export const studentApi = onRequest({ region: 'asia-south1', maxInstances: 3, timeoutSeconds: 30 }, (req, res) => {
  req.url = req.url.replace(/^\/account-api(?=\/)/, '');
  return createStudentApi({ db, auth: getAuth(),
    chapterCourseId: courseId, signMedia: createChapterStorage(getStorage().bucket()).signMedia,
    deletionWorkerEnabled: process.env.ENABLE_ACCOUNT_DELETION_WORKER === 'true',
  })(req, res);
});

export const adminApi = onRequest({ region: 'asia-south1', maxInstances: 3, timeoutSeconds: 120,
  memory: '512MiB' }, (req, res) => {
  const project = process.env.GCLOUD_PROJECT;
  const origins = [`https://${project}.web.app`, `https://${project}.firebaseapp.com`, ...extraOrigins.value().split(',').map(x => x.trim()).filter(Boolean)];
  if (process.env.FUNCTIONS_EMULATOR === 'true') origins.push('http://127.0.0.1:5173', 'http://localhost:5173');
  const bunny = createChapterStorage(getStorage().bucket());
  // Hosting forwards /api/* to this function; direct function URLs use the same routes.
  req.url = req.url.replace(/^\/api(?=\/|$)/, '') || '/';
  return createApi({ db, auth: getAuth(), bunny, allowedOrigins: origins, chapterCourseId: courseId })(req, res);
});

// Stable event IDs make retries safe: no duplicate counts or reply notifications.
export const forumReplyCreated = onDocumentCreated({ document: 'forum_posts/{postId}/comments/{commentId}', region: 'asia-south1', maxInstances: 3 }, event => handleReplyCreated(db, event));

export const completeAccountDeletions = process.env.ENABLE_ACCOUNT_DELETION_WORKER === 'true' ? onSchedule({
  schedule: 'every 60 minutes', region: 'asia-south1', timeoutSeconds: 540, maxInstances: 1,
}, () => processDueAccountDeletions({ db, auth: getAuth() })) : undefined;

const courseId = 'orange-elixirs-course';
function configurePurchaseWebhook() {
  const appleProduct = defineString('APPLE_PASS_PRODUCT_ID');
  const googleProduct = defineString('GOOGLE_PASS_PRODUCT_ID');
  const revenueCatSecret = defineSecret('REVENUECAT_WEBHOOK_SECRET');
  return onRequest({
    region: 'asia-south1', maxInstances: 3, timeoutSeconds: 30, secrets: [revenueCatSecret],
  }, (req, res) => createPurchaseWebhook({
    db, secret: revenueCatSecret.value(), courseId,
    products: { APP_STORE: appleProduct.value(), PLAY_STORE: googleProduct.value() },
  })(req, res));
}

export const purchaseWebhook = process.env.ENABLE_REVENUECAT_WEBHOOK === 'true'
  ? configurePurchaseWebhook() : undefined;
