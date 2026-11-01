import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { createApi } from './api.mjs';
import { createBunny } from './bunny.mjs';
import { handleReplyCreated } from './notifications.mjs';
import { createStudentApi } from './student-api.mjs';
import { createMediaSigner } from './course-access.mjs';

initializeApp();
const db = getFirestore();
const storageKey = defineSecret('BUNNY_STORAGE_PASSWORD');
const streamKey = defineSecret('BUNNY_STREAM_API_KEY');
const storageZone = defineString('BUNNY_STORAGE_ZONE', { default: '' });
const storageHost = defineString('BUNNY_STORAGE_HOST', { default: '' });
const storageEndpoint = defineString('BUNNY_STORAGE_ENDPOINT', { default: 'storage.bunnycdn.com' });
const streamLibrary = defineString('BUNNY_STREAM_LIBRARY_ID', { default: '' });
const streamHost = defineString('BUNNY_STREAM_HOST', { default: '' });
const extraOrigins = defineString('ADMIN_ALLOWED_ORIGINS', { default: '' });
const storageTokenKey = defineSecret('BUNNY_STORAGE_TOKEN_KEY');
const streamTokenKey = defineSecret('BUNNY_STREAM_TOKEN_KEY');

export const studentApi = onRequest({ region: 'asia-south1', maxInstances: 3, timeoutSeconds: 30,
  secrets: [storageTokenKey, streamTokenKey] }, (req, res) => createStudentApi({ db, auth: getAuth(),
    signMedia: createMediaSigner([{ host: storageHost.value(), key: storageTokenKey.value() }, { host: streamHost.value(), key: streamTokenKey.value() }]),
  })(req, res));

export const adminApi = onRequest({ region: 'asia-south1', maxInstances: 3, timeoutSeconds: 120,
  memory: '512MiB', secrets: [storageKey, streamKey] }, (req, res) => {
  const project = process.env.GCLOUD_PROJECT;
  const origins = [`https://${project}.web.app`, `https://${project}.firebaseapp.com`, ...extraOrigins.value().split(',').map(x => x.trim()).filter(Boolean)];
  if (process.env.FUNCTIONS_EMULATOR === 'true') origins.push('http://127.0.0.1:5173', 'http://localhost:5173');
  const bunny = createBunny({ storageZone: storageZone.value(), storageKey: storageKey.value(), storageHost: storageHost.value(),
    storageEndpoint: storageEndpoint.value(), streamLibrary: streamLibrary.value(), streamKey: streamKey.value(), streamHost: streamHost.value() });
  // Hosting forwards /api/* to this function; direct function URLs use the same routes.
  req.url = req.url.replace(/^\/api(?=\/|$)/, '') || '/';
  return createApi({ db, auth: getAuth(), bunny, allowedOrigins: origins })(req, res);
});

// Stable event IDs make retries safe: no duplicate counts or reply notifications.
export const forumReplyCreated = onDocumentCreated({ document: 'forum_posts/{postId}/comments/{commentId}', region: 'asia-south1', maxInstances: 3 }, event => handleReplyCreated(db, event));
