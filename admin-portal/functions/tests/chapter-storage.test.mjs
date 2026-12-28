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

test('public free chapter PDFs are stored at public/free/{chapterId}-{rev}.pdf with immutable cache headers and cleaned up', async () => {
  const objects = new Map();
  const bucket = {
    name: 'test-notes',
    file: name => ({
      save: async (bytes, options) => { objects.set(name, { bytes, options }); },
      download: async () => {
        if (!objects.has(name)) throw Object.assign(new Error('not found'), { code: 404 });
        return [objects.get(name).bytes];
      },
    }),
    getFiles: async ({ prefix }) => {
      const matched = [...objects.keys()]
        .filter(k => k.startsWith(prefix))
        .map(name => ({
          name,
          delete: async () => { objects.delete(name); },
        }));
      return [matched];
    },
  };

  const library = createChapterStorage(bucket);
  const { pdfUrl } = await library.uploadPdf(Buffer.from('%PDF-1.7-free').toString('base64'));
  await assert.rejects(
    library.publishFreeChapterPdf({ chapterId: 'ch1', rev: 'r1', sourcePdfUrl: 'https://other.example/evil.pdf' }),
    /unavailable/,
  );

  const v1 = await library.publishFreeChapterPdf({ chapterId: 'ch1', rev: 'r1', sourcePdfUrl: pdfUrl });
  assert.equal(v1.path, 'public/free/ch1-r1.pdf');
  assert.equal(v1.url, 'https://storage.googleapis.com/test-notes/public/free/ch1-r1.pdf');
  assert.equal(objects.get('public/free/ch1-r1.pdf').options.metadata.cacheControl, 'public, max-age=31536000, immutable');

  const v2 = await library.publishFreeChapterPdf({ chapterId: 'ch1', rev: 'r2', sourcePdfUrl: pdfUrl });
  const removed = await library.removeFreeChapterPdfs('ch1', { keepPath: v2.path });
  assert.equal(removed, 1);
  assert.equal(objects.has('public/free/ch1-r1.pdf'), false);
  assert.equal(objects.has('public/free/ch1-r2.pdf'), true);
});
