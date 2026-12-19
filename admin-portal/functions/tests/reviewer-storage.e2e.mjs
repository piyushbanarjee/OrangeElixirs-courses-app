import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import express from 'express';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { createApi } from '../api.mjs';
import { createStudentApi } from '../student-api.mjs';
import { createChapterStorage } from '../chapter-storage.mjs';

function syntheticPdf() {
  const stream = 'BT /F1 20 Tf 40 220 Td (Orange Elixirs test chapter) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 280] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf);
}

test('reviewer signs in and retrieves the owner-uploaded PDF from the emulator', async () => {
  const projectId = process.env.GCLOUD_PROJECT;
  assert.match(projectId || '', /^demo-/);
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST || process.env.STORAGE_EMULATOR_HOST;
  assert.match(authHost || '', /^127\.0\.0\.1:/);
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^127\.0\.0\.1:/);
  assert.match(storageHost || '', /^(https?:\/\/)?127\.0\.0\.1:/);

  const firebase = initializeApp({ projectId, storageBucket: projectId + '.appspot.com' }, 'chapter-e2e');
  try {
    const auth = getAuth(firebase);
    const db = getFirestore(firebase);
    const bucket = getStorage(firebase).bucket();
    const courseId = 'orange-elixirs-course';
    const pdf = syntheticPdf();
    let now = Date.now();
    const tickets = new Map();
    // The emulator stores the actual bytes. It does not implement GCS V4 signing,
    // so only that adapter is replaced by an expiring local download ticket.
    const storage = createChapterStorage({
      name: bucket.name,
      file(path) {
        const file = bucket.file(path);
        return {
          save: (...args) => file.save(...args),
          async getSignedUrl({ expires }) {
            const ticket = randomBytes(24).toString('hex');
            tickets.set(ticket, { file, expires });
            return ['http://localhost/download/' + ticket];
          },
        };
      },
    }, () => now);
    const signIn = async email => {
      const response = await fetch('http://' + authHost +
        '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'emulator-password', returnSecureToken: true }),
      });
      if (!response.ok) throw new Error('Emulator sign-in failed: ' + (await response.json()).error?.message);
      const { idToken } = await response.json();
      return 'Bearer ' + idToken;
    };

    const ownerAuth = { verifyIdToken: async () => ({
      uid: 'owner', email: 'owner@example.test', email_verified: true, firebase: { sign_in_provider: 'google.com' },
    }) };
    await db.doc('staff/owner').set({ role: 'owner', active: true });
    const admin = createApi({ db, auth: ownerAuth, bunny: storage, chapterCourseId: courseId });
    const upload = await request(admin).post('/media/pdf').set('Authorization', 'Bearer fixture-owner')
      .send({ base64: pdf.toString('base64') }).expect(201);
    const pdfUrl = upload.body.pdfUrl;
    await request(admin).post('/courses').set('Authorization', 'Bearer fixture-owner')
      .send({ title: 'Course', description: 'Synthetic fixture', status: 'published', accessDays: 42, plannedPricePaise: 149900,
        modules: [{ id: 'review', title: 'Review chapter', pdfUrl }, { id: 'paid', title: 'Paid chapter', pdfUrl }] }).expect(201);

    const reviewer = await auth.createUser({ email: 'reviewer@example.test', password: 'emulator-password', emailVerified: true });
    await auth.setCustomUserClaims(reviewer.uid, { course_reviewer: true });
    const reviewExpiry = now + 60000;
    await db.doc('review_access/' + reviewer.uid).set({ courseId, chapterId: 'review', expiresAtMs: reviewExpiry });
    const authorization = await signIn('reviewer@example.test');
    const reader = createStudentApi({ db, auth, signMedia: storage.signMedia, chapterCourseId: courseId, now: () => now });
    const get = path => request(reader).get('/courses/' + courseId + path).set('Authorization', authorization);
    const details = await get('').expect(200);
    assert.deepEqual(details.body.course.modules.map(chapter => chapter.id), ['review']);
    assert.equal(details.body.course.accessDays, 42);
    assert.equal(details.body.course.pricePaise, null);
    assert.equal((await db.doc('courses/' + courseId).get()).data().plannedPricePaise, 149900);
    await get('/modules/paid/media?kind=pdf').expect(404);
    const media = await get('/modules/review/media?kind=pdf').expect(200);
    const ticket = tickets.get(new URL(media.body.pdfUrl).pathname.split('/').at(-1));
    assert.equal(ticket.expires, reviewExpiry);
    const download = express();
    download.get('/download/:ticket', async (req, res, next) => {
      const entry = tickets.get(req.params.ticket);
      if (!entry || entry.expires <= now) return res.sendStatus(403);
      try {
        const [bytes] = await entry.file.download();
        res.type('application/pdf').send(bytes);
      } catch (error) { next(error); }
    });
    const downloadPath = new URL(media.body.pdfUrl).pathname;
    const downloaded = await request(download).get(downloadPath)
      .buffer(true).parse((res, done) => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      }).expect('Content-Type', /application\/pdf/).expect(200);
    assert.deepEqual(downloaded.body, pdf);

    const directUrl = 'http://' + storageHost.replace(/^https?:\/\//, '') + '/v0/b/' +
      bucket.name + '/o/' + encodeURIComponent(ticket.file.name) + '?alt=media';
    const direct = await fetch(directUrl, { headers: { Authorization: authorization } });
    assert.equal(direct.status, 403, 'Firebase client must not get a raw chapter');
    now = reviewExpiry + 1;
    await request(download).get(downloadPath).expect(403);
    await get('/modules/review/media?kind=pdf').expect(403);
  } finally {
    await deleteApp(firebase);
  }
});
