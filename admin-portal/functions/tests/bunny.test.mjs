import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBunny } from '../bunny.mjs';
const config = { streamLibrary: '12', streamKey: 'private-key', streamHost: 'stream.b-cdn.net', storageKey: 'storage-key', storageZone: 'notes', storageHost: 'notes.b-cdn.net' };
test('browser receives an expiring video-specific signature, never the Bunny key', async () => {
  const calls = []; const bunny = createBunny(config, async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({ guid: 'video-id' }) }; });
  const signed = await bunny.createVideo('Lesson'); assert.equal(signed.videoId, 'video-id'); assert.equal(signed.signature.length, 64);
  assert.equal(JSON.stringify(signed).includes('private-key'), false); assert.equal(calls[0].options.headers.AccessKey, 'private-key');
  assert.equal(signed.videoUrl, 'https://stream.b-cdn.net/video-id/playlist.m3u8');
});
test('PDF uploads validate file bytes, use server credentials and generate safe paths', async () => {
  const calls = []; const bunny = createBunny(config, async (url, options) => { calls.push({ url, options }); return { ok: true }; });
  await assert.rejects(bunny.uploadPdf(Buffer.from('<html>bad</html>').toString('base64')));
  const result = await bunny.uploadPdf(Buffer.from('%PDF-1.7 notes').toString('base64'));
  assert.match(result.pdfUrl, /^https:\/\/notes.b-cdn.net\/notes\/.*\.pdf$/); assert.equal(calls.length, 1); assert.equal(calls[0].options.headers.AccessKey, 'storage-key');
});
test('missing configuration and failed upstream responses never claim success', async () => {
  await assert.rejects(createBunny({}).createVideo('Video'), /not configured/);
  await assert.rejects(createBunny(config, async () => ({ ok: false })).createVideo('Video'), /could not complete/);
});
