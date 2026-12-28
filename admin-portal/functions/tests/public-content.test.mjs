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

test('publicContent strips draftTitle and draft fields from legal docs and content', async () => {
  const handler = createPublicContentHandler({
    readBundle: async () => ({
      generatedAt: '2026-12-27T00:00:00.000Z',
      content: {
        home: { title: 'Published Home', draftTitle: 'SECRET HOME DRAFT', body: 'Live', draftBody: 'SECRET BODY', status: 'published', revision: 1 },
      },
      announcements: [],
      legal: {
        terms: { version: 2, title: 'Published Terms', draftTitle: 'SECRET LEGAL DRAFT', body: 'Live legal', draftBody: 'SECRET', status: 'published' },
        privacy: { version: 1, title: 'Draft Privacy', status: 'draft' },
      },
    }),
  });
  const res = makeRes();
  await handler({ method: 'GET', get: () => undefined }, res);
  assert.equal(res.statusCode, 200);
  const parsed = JSON.parse(res.body);
  assert.equal(parsed.content.home.title, 'Published Home');
  assert.equal(parsed.content.home.draftTitle, undefined);
  assert.equal(parsed.legal.terms.title, 'Published Terms');
  assert.equal(parsed.legal.terms.draftTitle, undefined);
  assert.equal(parsed.legal.privacy, undefined);
  assert.equal(res.body.includes('SECRET'), false);
});

test('publicContent serves GET /public/course with 5-minute CDN cache and no private file paths', async () => {
  const handler = createPublicContentHandler({
    readBundle: async () => ({
      content: {
        config: { title: 'Pricing', body: '₹999/month', status: 'published' },
      },
    }),
    readCourse: async () => ({
      id: 'orange-elixirs-course',
      title: 'Market Mastery',
      description: 'Focused study guide',
      status: 'published',
      modules: [
        {
          id: 'paid-1',
          title: 'Deep Dive',
          order: 1,
          pages: 24,
          isFree: false,
          pdfUrl: 'https://storage.googleapis.com/bucket/chapters/11111111-1111-1111-1111-111111111111.pdf',
        },
        {
          id: 'free-1',
          title: 'Start Here',
          order: 0,
          pages: 10,
          isFree: true,
          pdfUrl: 'https://storage.googleapis.com/bucket/chapters/22222222-2222-2222-2222-222222222222.pdf',
        },
      ],
    }),
    resolveFreePdfUrl: (chapterId, rev) => `https://storage.googleapis.com/bucket/public/free/${chapterId}-${rev}.pdf`,
  });

  const res = makeRes();
  await handler({ method: 'GET', path: '/public/course', get: () => undefined }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'public, max-age=300, s-maxage=300');
  assert.match(res.headers.etag, /^"[a-f0-9]{32}"$/);
  assert.equal(res.body.includes('chapters/'), false);
  assert.equal(res.body.includes('X-Goog-Signature'), false);

  const course = JSON.parse(res.body);
  assert.equal(course.title, 'Market Mastery');
  assert.equal(course.description, 'Focused study guide');
  assert.equal(course.priceText, '₹999/month');
  assert.equal(course.chapters.length, 2);
  assert.equal(course.chapters[0].id, 'free-1');
  assert.equal(course.chapters[0].pages, 10);
  assert.equal(course.chapters[0].isFree, true);
  assert.match(course.chapters[0].freePdfUrl, /^https:\/\/storage\.googleapis\.com\/bucket\/public\/free\/free-1-[a-f0-9]{16}\.pdf$/);
  assert.equal(course.chapters[0].pdfUrl, undefined);
  assert.equal(course.chapters[1].id, 'paid-1');
  assert.equal(course.chapters[1].isFree, false);
  assert.equal(course.chapters[1].pages, 24);
  assert.equal(course.chapters[1].freePdfUrl, undefined);
  assert.equal(course.chapters[1].pdfUrl, undefined);

  const res304 = makeRes();
  await handler({
    method: 'GET',
    path: '/public/course',
    get: name => (name.toLowerCase() === 'if-none-match' ? res.headers.etag : undefined),
  }, res304);
  assert.equal(res304.statusCode, 304);

  const draftHandler = createPublicContentHandler({
    readBundle: async () => null,
    readCourse: async () => ({ id: 'c', title: 'Draft', status: 'draft', modules: [] }),
  });
  const resDraft = makeRes();
  await draftHandler({ method: 'GET', path: '/public/course', get: () => undefined }, resDraft);
  assert.equal(resDraft.statusCode, 404);
});
