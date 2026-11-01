import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { accessState, courseMetadata, createMediaSigner } from '../course-access.mjs';
const now = Date.parse('2026-11-01T00:00:00Z');
test('server expiry fails closed and revocation takes precedence', () => {
  assert.equal(accessState({ status: 'active', expiresAt: new Date(now).toISOString() }, now), 'expired');
  assert.equal(accessState({ status: 'revoked', expiresAt: '2027-01-01' }, now), 'revoked');
  assert.equal(accessState({ status: 'pending', expiresAt: '2027-01-01' }, now), 'unavailable');
});
test('catalog allowlist never exposes media URLs or private fields', () => {
  const metadata = courseMetadata('course', { title: 'Course', secret: 'private', pricePaise: 200000, accessDays: 22, modules: [{ id: 'one', title: 'Lesson', videoUrl: 'https://cdn.example.com/video.mp4', pdfUrl: 'https://cdn.example.com/notes.pdf', bunnyVideoId: 'private-id' }] }, null, now);
  assert.equal(JSON.stringify(metadata).includes('https://'), false); assert.equal(JSON.stringify(metadata).includes('private'), false);
  assert.equal(metadata.modules[0].hasVideo, true); assert.equal(metadata.enrollmentOpen, true);
  assert.equal(courseMetadata('legacy', { modules: [] }, null, now).enrollmentOpen, false);
});
test('signed files expire no later than enrollment and match Bunny HMAC format', () => {
  const sign = createMediaSigner([{ host: 'media.b-cdn.net', key: 'server-key' }], () => now);
  const signed = sign('https://media.b-cdn.net/notes.pdf', now + 120000);
  const parsed = new URL(signed.url), expires = Math.floor((now + 120000) / 1000);
  assert.equal(parsed.searchParams.get('expires'), String(expires));
  assert.equal(parsed.searchParams.get('token'), `HS256-${createHmac('sha256', 'server-key').update(`/notes.pdf${expires}`).digest('base64url')}`);
  assert.equal(signed.url.includes('server-key'), false);
});
test('HLS uses path tokens so segment requests inherit a lesson-scoped token', () => {
  const sign = createMediaSigner([{ host: 'media.b-cdn.net', key: 'server-key' }], () => now);
  const signed = sign('https://media.b-cdn.net/video-id/playlist.m3u8', now + 86400000);
  assert.match(signed.url, /\/bcdn_token=HS256-/); assert.match(signed.url, /token_path=%2Fvideo-id%2F\/video-id\/playlist.m3u8/);
  assert.equal(Date.parse(signed.expiresAt), now + 15 * 60000);
});
test('unknown hosts, credentials, unsigned zones, pre-signed URLs and expired enrollment are rejected', () => {
  const sign = createMediaSigner([{ host: 'media.b-cdn.net', key: 'server-key' }], () => now);
  for (const value of ['http://media.b-cdn.net/video.mp4', 'https://evil.example.com/a', 'https://user:secret@media.b-cdn.net/a', 'https://media.b-cdn.net/a?token=old', 'https://media.b-cdn.net/playlist.m3u8']) assert.throws(() => sign(value, now + 100000));
  assert.throws(() => sign('https://media.b-cdn.net/a', now));
  assert.throws(() => createMediaSigner([{ host: 'media.b-cdn.net', key: '' }], () => now)('https://media.b-cdn.net/a', now + 100000));
});
