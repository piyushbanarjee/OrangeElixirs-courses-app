import { randomUUID } from 'node:crypto';
import { requireValue } from './domain.mjs';

export function createChapterStorage(bucket, now = Date.now) {
  const prefix = 'https://storage.googleapis.com/' + bucket.name + '/';
  const pathFor = address => typeof address === 'string' && address.startsWith(prefix) ? address.slice(prefix.length) : '';
  const ownsPdf = address => /^chapters\/[a-f0-9-]{36}\.pdf$/.test(pathFor(address));
  return {
    ownsPdf,
    configured: true,
    async uploadPdf(base64) {
      requireValue(typeof base64 === 'string' && base64.length <= 14000000 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(base64), 'Invalid PDF upload.');
      const bytes = Buffer.from(base64, 'base64');
      requireValue(bytes.length <= 10 * 1024 * 1024 && bytes.subarray(0, 5).toString() === '%PDF-',
        'Choose a valid PDF up to 10 MB.');
      const path = 'chapters/' + randomUUID() + '.pdf';
      await bucket.file(path).save(bytes, {
        resumable: false,
        metadata: { contentType: 'application/pdf', cacheControl: 'private, no-store' },
        preconditionOpts: { ifGenerationMatch: 0 },
      });
      return { pdfUrl: prefix + path };
    },
    async signMedia(address, accessExpiry) {
      const path = pathFor(address);
      requireValue(/^chapters\/[a-f0-9-]{36}\.pdf$/.test(path), 'This chapter PDF is unavailable.', 404);
      const expires = Math.min(accessExpiry, now() + 5 * 60000);
      requireValue(expires > now(), 'Your course access has expired.', 403);
      const [url] = await bucket.file(path).getSignedUrl({ version: 'v4', action: 'read', expires });
      return { url, expiresAt: new Date(expires).toISOString() };
    },
    async uploadPublicBundle(payload) {
      const path = 'public/content-bundle.json';
      const bytes = Buffer.from(JSON.stringify(payload), 'utf8');
      await bucket.file(path).save(bytes, {
        resumable: false,
        metadata: {
          contentType: 'application/json; charset=utf-8',
          cacheControl: 'public, max-age=300',
        },
      });
      return { bundleUrl: prefix + path, cacheControl: 'public, max-age=300' };
    },
    async readPublicBundle() {
      const file = bucket.file('public/content-bundle.json');
      try {
        const [bytes] = await file.download();
        return JSON.parse(bytes.toString('utf8'));
      } catch (error) {
        if (error?.code === 404 || error?.code === 'ENOENT') return null;
        throw error;
      }
    },
  };
}
