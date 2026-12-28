import { initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { cleanupAbandonedAccounts, createAppleTokenManager, processDueAccountDeletions } from './account-deletion.mjs';
import { defineSecret, defineString } from 'firebase-functions/params';
import { createApi } from './api.mjs';
import { createChapterStorage } from './chapter-storage.mjs';
import { createPublicContentHandler } from './public-content.mjs';
import { createStudentApi } from './student-api.mjs';
import { createPurchaseWebhook } from './purchase-webhook.mjs';
import { createPublicSupportApi } from './support-public.mjs';
import { purgeExpiredResolvedTickets } from './support.mjs';

initializeApp();
const db = getFirestore();
const extraOrigins = defineString('ADMIN_ALLOWED_ORIGINS', { default: '' });
const appleProduct = defineString('APPLE_PASS_PRODUCT_ID', { default: '' });
const googleProduct = defineString('GOOGLE_PASS_PRODUCT_ID', { default: '' });
const testProduct = defineString('TEST_PASS_PRODUCT_ID', { default: '' });
const revenueCatEntitlementId = defineString('REVENUECAT_ENTITLEMENT_ID', { default: '' });
const applePrivateKey = defineSecret('APPLE_PRIVATE_KEY');
const revenueCatApiKey = defineSecret('REVENUECAT_API_KEY');
const courseId = 'orange-elixirs-course';
const deletionWorkerEnabled = process.env.ENABLE_ACCOUNT_DELETION_WORKER !== 'false';
const enforceAppCheck = process.env.ENFORCE_APP_CHECK === 'true';
const webhookEnabled = process.env.ENABLE_REVENUECAT_WEBHOOK === 'true';
const getAppleTokens = () => createAppleTokenManager({ privateKey: applePrivateKey.value() || '' });

if ((process.env.APPLE_PASS_PRODUCT_ID || process.env.GOOGLE_PASS_PRODUCT_ID) && !webhookEnabled) {
  throw new Error('ENABLE_REVENUECAT_WEBHOOK must be true when store product IDs are configured.');
}

const lazyAuth = {
  verifyIdToken: (...args) => getAuth().verifyIdToken(...args),
  getUser: (...args) => getAuth().getUser(...args),
  updateUser: (...args) => getAuth().updateUser(...args),
  deleteUser: (...args) => getAuth().deleteUser(...args),
  getUserByEmail: (...args) => getAuth().getUserByEmail(...args),
};
const lazyAppCheck = {
  verifyToken: token => getAppCheck().verifyToken(token),
};
const lazyAppleTokens = {
  get configured() { return getAppleTokens().configured; },
  exchangeCode: code => getAppleTokens().exchangeCode(code),
  revokeToken: token => getAppleTokens().revokeToken(token),
};
const getChapterStorage = () => createChapterStorage(getStorage().bucket());
const lazyStorage = {
  get configured() { return getChapterStorage().configured; },
  uploadPdf: base64 => getChapterStorage().uploadPdf(base64),
  ownsPdf: value => getChapterStorage().ownsPdf(value),
  freePdfUrl: (chapterId, rev) => getChapterStorage().freePdfUrl(chapterId, rev),
  publishFreeChapterPdf: args => getChapterStorage().publishFreeChapterPdf(args),
  removeFreeChapterPdfs: (chapterId, opts) => getChapterStorage().removeFreeChapterPdfs(chapterId, opts),
  signMedia: (path, expiresAt) => getChapterStorage().signMedia(path, expiresAt),
  uploadPublicBundle: payload => getChapterStorage().uploadPublicBundle(payload),
  readPublicBundle: () => getChapterStorage().readPublicBundle(),
};

const getStoreProducts = () => ({
  APP_STORE: appleProduct.value(),
  PLAY_STORE: googleProduct.value(),
  ...(testProduct.value() ? { TEST_STORE: testProduct.value() } : {}),
});

const getAllowedOrigins = () => {
  const project = process.env.GCLOUD_PROJECT;
  const origins = [`https://${project}.web.app`, `https://${project}.firebaseapp.com`, ...extraOrigins.value().split(',').map(x => x.trim()).filter(Boolean)];
  if (process.env.FUNCTIONS_EMULATOR === 'true') origins.push('http://127.0.0.1:5173', 'http://localhost:5173');
  return origins;
};

function rejectOversizedBody(req, res, maxBytes) {
  const rawLength = Buffer.isBuffer(req.rawBody) ? req.rawBody.length : 0;
  const headerLength = Number(req.get?.('content-length') || 0);
  if (rawLength > maxBytes || (Number.isFinite(headerLength) && headerLength > maxBytes)) {
    res.status(413).json({ error: 'Request payload is too large.' });
    return true;
  }
  return false;
}

const studentApp = createStudentApi({
  db,
  auth: lazyAuth,
  chapterCourseId: courseId,
  signMedia: lazyStorage.signMedia,
  deletionWorkerEnabled,
  appleTokens: lazyAppleTokens,
  appCheck: lazyAppCheck,
  enforceAppCheck,
  revenueCatApiKey: () => revenueCatApiKey.value() || '',
  revenueCatEntitlementId: () => revenueCatEntitlementId.value() || '',
  storeProducts: getStoreProducts,
});

const adminApp = createApi({
  db,
  auth: lazyAuth,
  storage: lazyStorage,
  allowedOrigins: getAllowedOrigins,
  chapterCourseId: courseId,
});

export const studentApi = onRequest({
  region: 'asia-south1',
  maxInstances: 10,
  timeoutSeconds: 30,
  secrets: [applePrivateKey, revenueCatApiKey],
}, (req, res) => {
  if (rejectOversizedBody(req, res, 32 * 1024)) return;
  req.url = req.url.replace(/^\/account-api(?=\/)/, '');
  return studentApp(req, res);
});

export const adminApi = onRequest({
  region: 'asia-south1',
  maxInstances: 10,
  timeoutSeconds: 120,
  memory: '512MiB',
}, (req, res) => {
  if (rejectOversizedBody(req, res, 16 * 1024 * 1024)) return;
  req.url = req.url.replace(/^\/api(?=\/|$)/, '') || '/';
  return adminApp(req, res);
});

export const completeAccountDeletions = deletionWorkerEnabled ? onSchedule({
  schedule: 'every 60 minutes', region: 'asia-south1', timeoutSeconds: 540, maxInstances: 1, secrets: [applePrivateKey],
}, () => processDueAccountDeletions({ db, auth: getAuth(), appleTokens: getAppleTokens() })) : undefined;

export const cleanupAbandonedAccountsJob = onSchedule({
  schedule: 'every 24 hours', region: 'asia-south1', timeoutSeconds: 300, maxInstances: 1,
}, () => cleanupAbandonedAccounts({ db, auth: getAuth() }));

function configurePurchaseWebhook() {
  const revenueCatSecret = defineSecret('REVENUECAT_WEBHOOK_SECRET');
  const handler = createPurchaseWebhook({
    db,
    auth: lazyAuth,
    secret: () => revenueCatSecret.value(),
    courseId,
    products: getStoreProducts,
  });
  return onRequest({
    region: 'asia-south1', maxInstances: 10, timeoutSeconds: 30, secrets: [revenueCatSecret],
  }, (req, res) => {
    if (rejectOversizedBody(req, res, 256 * 1024)) return;
    return handler(req, res);
  });
}

export const purchaseWebhook = webhookEnabled ? configurePurchaseWebhook() : undefined;

const publicContentHandler = createPublicContentHandler({
  readBundle: () => lazyStorage.readPublicBundle(),
  readCourse: () => db.doc('courses/' + courseId).get().then(snap => (snap.exists ? { ...snap.data(), id: snap.id } : null)),
  resolveFreePdfUrl: (chapterId, rev) => lazyStorage.freePdfUrl(chapterId, rev),
});

export const publicContent = onRequest({
  region: 'asia-south1',
  memory: '256MiB',
  maxInstances: 3,
  timeoutSeconds: 15,
}, publicContentHandler);

const publicSupportApp = createPublicSupportApi({
  db,
  appCheck: lazyAppCheck,
  enforceAppCheck,
});

export const publicSupportApi = onRequest({
  region: 'asia-south1',
  memory: '256MiB',
  maxInstances: 5,
  timeoutSeconds: 20,
}, (req, res) => {
  if (rejectOversizedBody(req, res, 32 * 1024)) return;
  req.url = req.url.replace(/^\/public-support(?=\/)/, '') || '/';
  return publicSupportApp(req, res);
});

export const cleanupResolvedTicketsJob = onSchedule({
  schedule: 'every 24 hours',
  region: 'asia-south1',
  timeoutSeconds: 300,
  maxInstances: 1,
}, () => purgeExpiredResolvedTickets({ db }));
