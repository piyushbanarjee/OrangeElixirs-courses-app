import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicContentHandler } from '../public-content.mjs';

function makeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    body: null,
    set(k, v) { headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    sendStatus(code) { this.statusCode = code; return this; },
    json(data) { this.body = JSON.stringify(data); return this; },
    send(data) { this.body = data; return this; },
  };
}

test('publicContent returns 200 with ETag & Cache-Control, 304 on If-None-Match, and only published items', async () => {
  const handler = createPublicContentHandler({
    readBundle: async () => ({
      generatedAt: '2026-12-27T00:00:00.000Z',
      content: {
        home: { title: 'Home', body: 'Welcome', status: 'published', revision: 2 },
        faq: { title: 'Draft FAQ', body: 'Secret draft', status: 'draft', revision: 1 },
      },
      announcements: [
        { id: 'a1', title: 'Live', body: 'Published notice', status: 'published', publishedAt: '2026-12-27T00:00:00.000Z' },
        { id: 'a2', title: 'Draft', body: 'Hidden notice', status: 'draft' },
      ],
      legal: {
        terms: { version: 1, title: 'Terms', body: 'Sample', changeSummary: 'Init', material: false, effectiveAt: '2026-12-27T00:00:00.000Z' },
        privacy: { version: 0, title: 'Unpublished', body: 'Draft' },
      },
    }),
  });

  const res1 = makeRes();
  await handler({ method: 'GET', get: () => undefined }, res1);
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.headers['cache-control'], 'public, max-age=60, s-maxage=300');
  assert.match(res1.headers.etag, /^"[a-f0-9]{32}"$/);

  const parsed = JSON.parse(res1.body);
  assert.equal(parsed.content.home.title, 'Home');
  assert.equal(parsed.content.faq, undefined);
  assert.equal(parsed.announcements.length, 1);
  assert.equal(parsed.announcements[0].id, 'a1');
  assert.equal(parsed.legal.terms.version, 1);
  assert.equal(parsed.legal.privacy, undefined);

  const res2 = makeRes();
  await handler({ method: 'GET', get: name => (name.toLowerCase() === 'if-none-match' ? res1.headers.etag : undefined) }, res2);
  assert.equal(res2.statusCode, 304);

  const res3 = makeRes();
  await handler({ method: 'POST', get: () => undefined }, res3);
  assert.equal(res3.statusCode, 405);
});

test('publicContent caches bundle in memory for 60 seconds', async () => {
  let calls = 0;
  let clock = 1_000_000;
  const handler = createPublicContentHandler({
    cacheTtlMs: 60000,
    now: () => clock,
    readBundle: async () => {
      calls++;
      return {
        generatedAt: new Date(clock).toISOString(),
        content: { home: { title: `v${calls}`, body: 'Hello', status: 'published', revision: calls } },
        announcements: [],
        legal: {},
      };
    },
  });

  const first = makeRes();
  await handler({ method: 'GET', get: () => undefined }, first);
  assert.equal(JSON.parse(first.body).content.home.title, 'v1');
  assert.equal(calls, 1);

  clock += 30000;
  const second = makeRes();
  await handler({ method: 'GET', get: () => undefined }, second);
  assert.equal(JSON.parse(second.body).content.home.title, 'v1');
  assert.equal(calls, 1);

  clock += 30001;
  const third = makeRes();
  await handler({ method: 'GET', get: () => undefined }, third);
  assert.equal(JSON.parse(third.body).content.home.title, 'v2');
  assert.equal(calls, 2);
});
