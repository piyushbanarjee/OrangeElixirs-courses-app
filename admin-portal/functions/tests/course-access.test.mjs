import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessState, courseMetadata, hasChapterAccess, normalizeChapters } from '../course-access.mjs';
const now = Date.parse('2026-11-01T00:00:00Z');
test('server expiry fails closed and revocation takes precedence', () => {
  assert.equal(accessState({ status: 'active', expiresAt: new Date(now).toISOString() }, now), 'expired');
  assert.equal(accessState({ status: 'revoked', expiresAt: '2027-01-01' }, now), 'revoked');
  assert.equal(accessState({ status: 'pending', expiresAt: '2027-01-01' }, now), 'unavailable');
});
test('catalog allowlist never exposes media URLs or private fields and sorts chapters by order', () => {
  const metadata = courseMetadata('course', {
    title: 'Course', secret: 'private', pricePaise: 200000, accessDays: 22,
    modules: [
      { id: 'paid', title: 'Paid', order: 1, isFree: false, pdfUrl: 'https://cdn.example.com/paid.pdf' },
      { id: 'free', title: 'Free', order: 0, isFree: true, videoUrl: 'https://cdn.example.com/video.mp4', pdfUrl: 'https://cdn.example.com/free.pdf' },
    ],
  }, null, now);
  assert.equal(JSON.stringify(metadata).includes('https://'), false);
  assert.equal(JSON.stringify(metadata).includes('private'), false);
  assert.deepEqual(metadata.modules.map(m => [m.id, m.isFree, m.order, m.locked]), [
    ['free', true, 0, false],
    ['paid', false, 1, true],
  ]);
  assert.equal(metadata.modules[0].hasVideo, true);
  assert.match(metadata.modules[0].mediaVersion, /^[a-f0-9]{16}$/);
  const updatedMetadata = courseMetadata('course', {
    title: 'Course (Edited Title)', pricePaise: 200000, accessDays: 22, updatedAt: '2026-12-01T00:00:00Z',
    modules: [
      { id: 'free', title: 'Free', order: 0, isFree: true, pdfUrl: 'https://cdn.example.com/free.pdf' },
    ],
  }, null, now);
  assert.equal(updatedMetadata.modules[0].mediaVersion, metadata.modules[0].mediaVersion);
  const replacedPdfMetadata = courseMetadata('course', {
    title: 'Course', pricePaise: 200000, accessDays: 22, updatedAt: '2026-12-01T00:00:00Z',
    modules: [
      { id: 'free', title: 'Free', order: 0, isFree: true, pdfUrl: 'https://cdn.example.com/free-v2.pdf' },
    ],
  }, null, now);
  assert.notEqual(replacedPdfMetadata.modules[0].mediaVersion, metadata.modules[0].mediaVersion);
  assert.equal(metadata.enrollmentOpen, true);
  assert.equal(metadata.access.autoRenewing, null);
  assert.equal(courseMetadata('legacy', { modules: [] }, null, now).enrollmentOpen, false);
  const activeSub = courseMetadata('course', { pricePaise: 200000, accessDays: 30, modules: [] }, {
    status: 'active', expiresAt: '2026-12-01T00:00:00Z', autoRenewing: false, billingIssue: true,
  }, now);
  assert.equal(activeSub.access.autoRenewing, false);
  assert.equal(activeSub.access.billingIssue, true);
});
test('normalizeChapters falls back to index order and defaults isFree to false', () => {
  const normalized = normalizeChapters([{ id: 'a', title: 'A' }, { id: 'b', title: 'B', isFree: true }]);
  assert.deepEqual(normalized.map(m => ({ id: m.id, order: m.order, isFree: m.isFree })), [
    { id: 'a', order: 0, isFree: false },
    { id: 'b', order: 1, isFree: true },
  ]);
  assert.equal(hasChapterAccess(normalized[0], null, now), false);
  assert.equal(hasChapterAccess(normalized[1], null, now), true);
});
