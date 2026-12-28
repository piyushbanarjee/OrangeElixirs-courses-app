import { createHash } from 'node:crypto';
import { mediaVersionForChapter, normalizeChapters } from './course-access.mjs';

export function sanitizePublicBundle(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const content = {};
  if (input.content && typeof input.content === 'object') {
    for (const [key, item] of Object.entries(input.content)) {
      if (!item || typeof item !== 'object') continue;
      if (item.status && item.status !== 'published') continue;
      content[key] = {
        title: typeof item.title === 'string' ? item.title : '',
        body: typeof item.body === 'string' ? item.body : '',
        revision: Number.isInteger(item.revision) ? item.revision : 0,
        publishedAt: item.publishedAt || null,
      };
    }
  }
  const announcements = Array.isArray(input.announcements)
    ? input.announcements
      .filter(a => a && typeof a === 'object' && (!a.status || a.status === 'published'))
      .map(a => ({
        id: a.id || '',
        title: typeof a.title === 'string' ? a.title : '',
        body: typeof a.body === 'string' ? a.body : '',
        publishedAt: a.publishedAt || null,
        ...(a.legalType ? { legalType: a.legalType, legalVersion: a.legalVersion } : {}),
      }))
    : [];
  const legal = {};
  if (input.legal && typeof input.legal === 'object') {
    for (const [type, doc] of Object.entries(input.legal)) {
      if (!doc || typeof doc !== 'object' || !(doc.version > 0)) continue;
      if (doc.status && doc.status !== 'published') continue;
      legal[type] = {
        type,
        version: doc.version,
        title: typeof doc.title === 'string' ? doc.title : '',
        body: typeof doc.body === 'string' ? doc.body : '',
        changeSummary: typeof doc.changeSummary === 'string' ? doc.changeSummary : '',
        material: Boolean(doc.material),
        effectiveAt: doc.effectiveAt || doc.publishedAt || null,
        publishedAt: doc.publishedAt || null,
      };
    }
  }
  return {
    generatedAt: input.generatedAt || null,
    content,
    announcements,
    legal,
  };
}

export function sanitizePublicCourse(rawCourse, rawBundle = null, { resolveFreePdfUrl = null } = {}) {
  if (!rawCourse || typeof rawCourse !== 'object') return null;
  if (rawCourse.status && rawCourse.status !== 'published') return null;

  const bundleConfig = rawBundle?.content?.config;
  const priceText = typeof bundleConfig?.priceText === 'string' && bundleConfig.priceText.trim()
    ? bundleConfig.priceText.trim()
    : (typeof bundleConfig?.body === 'string' && bundleConfig.body.trim()
      ? bundleConfig.body.trim()
      : (typeof rawCourse.priceText === 'string' ? rawCourse.priceText.trim() : ''));

  const modules = normalizeChapters(rawCourse.modules);
  const chapters = modules.map(ch => {
    const isFree = ch.isFree === true;
    const rev = isFree && ch.pdfUrl ? mediaVersionForChapter(ch.pdfUrl) : null;
    const freePdfUrl = isFree && rev && typeof resolveFreePdfUrl === 'function'
      ? resolveFreePdfUrl(ch.id, rev)
      : null;
    return {
      id: ch.id,
      title: typeof ch.title === 'string' ? ch.title : '',
      pages: Number.isInteger(ch.pages) && ch.pages > 0 ? ch.pages : null,
      isFree,
      ...(freePdfUrl ? { freePdfUrl, mediaVersion: rev } : {}),
    };
  });

  return {
    id: typeof rawCourse.id === 'string' && rawCourse.id ? rawCourse.id : 'orange-elixirs-course',
    title: typeof rawCourse.title === 'string' ? rawCourse.title : 'Course',
    description: typeof rawCourse.description === 'string' ? rawCourse.description : '',
    priceText,
    chapters,
  };
}

function isPublicCourseRequest(req) {
  const path = typeof req.path === 'string' ? req.path : '';
  const url = typeof req.url === 'string' ? req.url.split('?')[0] : '';
  const target = (path || url).replace(/\/+$/, '');
  return target === '/public/course' || target.endsWith('/public/course');
}

export function createPublicContentHandler({
  readBundle,
  readCourse = null,
  resolveFreePdfUrl = null,
  cacheTtlMs = 60000,
  publicCourseCacheTtlMs = 300000,
  now = Date.now,
  logger = console,
}) {
  let cachedBundle = null;
  let cachedCourse = null;

  return async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.set('Allow', 'GET, HEAD');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    res.set('X-Content-Type-Options', 'nosniff');

    if (isPublicCourseRequest(req)) {
      res.set('Cache-Control', 'public, max-age=300, s-maxage=300');
      try {
        const currentTime = now();
        if (!cachedCourse || currentTime - cachedCourse.savedAt >= publicCourseCacheTtlMs) {
          if (typeof readCourse !== 'function') {
            return res.status(404).json({ error: 'Public course is unavailable.' });
          }
          const [rawCourse, rawBundle] = await Promise.all([
            readCourse(),
            typeof readBundle === 'function' ? readBundle().catch(() => null) : Promise.resolve(null),
          ]);
          const payload = sanitizePublicCourse(rawCourse, rawBundle, { resolveFreePdfUrl });
          if (!payload) return res.status(404).json({ error: 'Course not published yet.' });
          const body = JSON.stringify(payload);
          const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;
          cachedCourse = { body, etag, savedAt: currentTime };
        }
        res.set('ETag', cachedCourse.etag);
        res.set('Content-Type', 'application/json; charset=utf-8');
        if (req.get?.('if-none-match') === cachedCourse.etag) return res.sendStatus(304);
        if (req.method === 'HEAD') return res.sendStatus(200);
        return res.status(200).send(cachedCourse.body);
      } catch (error) {
        logger.error?.('publicCourse error', { message: error?.message || String(error) });
        return res.status(500).json({ error: 'Could not load course details.' });
      }
    }

    res.set('Cache-Control', 'public, max-age=60, s-maxage=300');
    try {
      const currentTime = now();
      if (!cachedBundle || currentTime - cachedBundle.savedAt >= cacheTtlMs) {
        const raw = await readBundle();
        if (!raw) return res.status(404).json({ error: 'Content bundle not published yet.' });
        const payload = sanitizePublicBundle(raw);
        const body = JSON.stringify(payload);
        const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;
        cachedBundle = { body, etag, savedAt: currentTime };
      }
      res.set('ETag', cachedBundle.etag);
      res.set('Content-Type', 'application/json; charset=utf-8');
      if (req.get?.('if-none-match') === cachedBundle.etag) return res.sendStatus(304);
      if (req.method === 'HEAD') return res.sendStatus(200);
      return res.status(200).send(cachedBundle.body);
    } catch (error) {
      logger.error?.('publicContent error', { message: error?.message || String(error) });
      return res.status(500).json({ error: 'Could not load content bundle.' });
    }
  };
}
