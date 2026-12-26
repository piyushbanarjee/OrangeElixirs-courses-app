import test from 'node:test';
import assert from 'node:assert/strict';
import { createChapterStorage } from '../chapter-storage.mjs';

test('private chapter delivery signs only owned PDFs and never outlasts enrollment', async () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  let stored;
  const bucket = {
    name: 'test-notes',
    file: name => ({
      save: async (bytes, options) => { stored = { name, bytes, options }; },
      getSignedUrl: async options => {
        assert.equal(name, stored.name);
        assert.equal(options.expires, now + 60000);
        return ['https://signed.example/chapter'];
      },
    }),
  };
  const library = createChapterStorage(bucket, () => now);
  await assert.rejects(library.uploadPdf(Buffer.from('not a PDF').toString('base64')), /valid PDF/);
  const { pdfUrl } = await library.uploadPdf(Buffer.from('%PDF-1.7').toString('base64'));
  assert.equal(library.ownsPdf(pdfUrl), true);
  assert.equal(stored.options.metadata.cacheControl, 'private, no-store');
  await assert.rejects(library.signMedia('https://other.example/notes.pdf', now + 60000), /unavailable/);
  await assert.rejects(library.signMedia(pdfUrl, now), /expired/);
  assert.deepEqual(await library.signMedia(pdfUrl, now + 60000), {
    url: 'https://signed.example/chapter', expiresAt: '2026-12-01T00:01:00.000Z',
  });
  const bundle = await library.uploadPublicBundle({ content: { home: { title: 'Home' } } });
  assert.equal(stored.name, 'public/content-bundle.json');
  assert.equal(stored.options.metadata.cacheControl, 'public, max-age=300');
  assert.equal(bundle.bundleUrl, 'https://storage.googleapis.com/test-notes/public/content-bundle.json');
});
