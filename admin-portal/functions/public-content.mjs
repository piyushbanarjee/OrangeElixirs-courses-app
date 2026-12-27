import { createHash } from 'node:crypto';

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

export function createPublicContentHandler({ readBundle, cacheTtlMs = 60000, now = Date.now, logger = console }) {
  let cached = null;
  return async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.set('Allow', 'GET, HEAD');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'public, max-age=60, s-maxage=300');
    try {
      const currentTime = now();
      if (!cached || currentTime - cached.savedAt >= cacheTtlMs) {
        const raw = await readBundle();
        if (!raw) return res.status(404).json({ error: 'Content bundle not published yet.' });
        const payload = sanitizePublicBundle(raw);
        const body = JSON.stringify(payload);
        const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"`;
        cached = { body, etag, savedAt: currentTime };
      }
      res.set('ETag', cached.etag);
      res.set('Content-Type', 'application/json; charset=utf-8');
      if (req.get?.('if-none-match') === cached.etag) return res.sendStatus(304);
      if (req.method === 'HEAD') return res.sendStatus(200);
      return res.status(200).send(cached.body);
    } catch (error) {
      logger.error?.('publicContent error', { message: error?.message || String(error) });
      return res.status(500).json({ error: 'Could not load content bundle.' });
    }
  };
}
