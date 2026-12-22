export function pdfCacheIndexKey(uid) {
  return `pdf_cache_index:${uid}`;
}

export function chapterCacheKey(courseId, moduleId) {
  return `${courseId}:${moduleId}`;
}

export function shouldInvalidateCacheEntry(entry, expectedVersion) {
  if (!entry) return true;
  if (!expectedVersion) return false;
  return entry.mediaVersion !== expectedVersion;
}

export function isCachedEntryValid(entry, nowMs = Date.now()) {
  if (!entry?.fileUri) return false;
  if (entry.isFree === true) return true;
  const expiresMs = Date.parse(entry.accessExpiresAt);
  return Number.isFinite(expiresMs) && expiresMs > nowMs;
}
