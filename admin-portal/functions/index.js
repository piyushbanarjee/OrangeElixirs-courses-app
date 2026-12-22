import { initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { createAppleTokenManager, processDueAccountDeletions } from './account-deletion.mjs';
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
const applePrivateKey = defineSecret('APPLE_PRIVATE_KEY');
const courseId = 'orange-elixirs-course';
const deletionWorkerEnabled = process.env.ENABLE_ACCOUNT_DELETION_WORKER !== 'false';
const enforceAppCheck = process.env.ENFORCE_APP_CHECK === 'true';
const webhookEnabled = process.env.ENABLE_REVENUECAT_WEBHOOK === 'true';
const getAppleTokens = () => createAppleTokenManager({ privateKey: applePrivateKey.value() || '' });

if ((process.env.APPLE_PASS_PRODUCT_ID || process.env.GOOGLE_PASS_PRODUCT_ID) && !webhookEnabled) {
  throw new Error('ENABLE_REVENUECAT_WEBHOOK must be true when store product IDs are configured.');
}

export const studentApi = onRequest({ region: 'asia-south1', maxInstances: 3, timeoutSeconds: 30, secrets: [applePrivateKey] }, (req, res) => {
  req.url = req.url.replace(/^\/account-api(?=\/)/, '');
  return createStudentApi({
    db, auth: getAuth(),
    chapterCourseId: courseId,
    signMedia: createChapterStorage(getStorage().bucket()).signMedia,
    deletionWorkerEnabled,
    appleTokens: getAppleTokens(),
    appCheck: getAppCheck(),
    enforceAppCheck,
  })(req, res);
});

export const adminApi = onRequest({ region: 'asia-south1', maxInstances: 3, timeoutSeconds: 120, memory: '512MiB' }, (req, res) => {
  const project = process.env.GCLOUD_PROJECT;
  const origins = [`https://${project}.web.app`, `https://${project}.firebaseapp.com`, ...extraOrigins.value().split(',').map(x => x.trim()).filter(Boolean)];
  if (process.env.FUNCTIONS_EMULATOR === 'true') origins.push('http://127.0.0.1:5173', 'http://localhost:5173');
  const storage = createChapterStorage(getStorage().bucket());
  req.url = req.url.replace(/^\/api(?=\/|$)/, '') || '/';
  return createApi({ db, auth: getAuth(), storage, allowedOrigins: origins, chapterCourseId: courseId })(req, res);
});

export const forumReplyCreated = onDocumentCreated({
  document: 'forum_posts/{postId}/comments/{commentId}',
  region: 'asia-south1',
  maxInstances: 3,
  retry: true,
}, event => handleReplyCreated(db, event));

export const completeAccountDeletions = deletionWorkerEnabled ? onSchedule({
  schedule: 'every 60 minutes', region: 'asia-south1', timeoutSeconds: 540, maxInstances: 1, secrets: [applePrivateKey],
}, () => processDueAccountDeletions({ db, auth: getAuth(), appleTokens: getAppleTokens() })) : undefined;

function configurePurchaseWebhook() {
  const appleProduct = defineString('APPLE_PASS_PRODUCT_ID');
  const googleProduct = defineString('GOOGLE_PASS_PRODUCT_ID');
  const testProduct = defineString('TEST_PASS_PRODUCT_ID', { default: '' });
  const revenueCatSecret = defineSecret('REVENUECAT_WEBHOOK_SECRET');
  return onRequest({
    region: 'asia-south1', maxInstances: 3, timeoutSeconds: 30, secrets: [revenueCatSecret],
  }, (req, res) => createPurchaseWebhook({
    db, secret: revenueCatSecret.value(), courseId,
    products: {
      APP_STORE: appleProduct.value(),
      PLAY_STORE: googleProduct.value(),
      ...(testProduct.value() ? { TEST_STORE: testProduct.value() } : {}),
    },
  })(req, res));
}

export const purchaseWebhook = webhookEnabled ? configurePurchaseWebhook() : undefined;
