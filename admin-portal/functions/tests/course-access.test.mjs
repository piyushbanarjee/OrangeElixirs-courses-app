import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessState, courseMetadata } from '../course-access.mjs';
const now = Date.parse('2026-11-01T00:00:00Z');
test('server expiry fails closed and revocation takes precedence', () => {
  assert.equal(accessState({ status: 'active', expiresAt: new Date(now).toISOString() }, now), 'expired');
  assert.equal(accessState({ status: 'revoked', expiresAt: '2027-01-01' }, now), 'revoked');
  assert.equal(accessState({ status: 'pending', expiresAt: '2027-01-01' }, now), 'unavailable');
});
test('catalog allowlist never exposes media URLs or private fields', () => {
  const metadata = courseMetadata('course', { title: 'Course', secret: 'private', pricePaise: 200000, accessDays: 22, modules: [{ id: 'one', title: 'Lesson', videoUrl: 'https://cdn.example.com/video.mp4', pdfUrl: 'https://cdn.example.com/notes.pdf' }] }, null, now);
  assert.equal(JSON.stringify(metadata).includes('https://'), false); assert.equal(JSON.stringify(metadata).includes('private'), false);
  assert.equal(metadata.modules[0].hasVideo, true); assert.equal(metadata.enrollmentOpen, true);
  assert.equal(courseMetadata('legacy', { modules: [] }, null, now).enrollmentOpen, false);
});
