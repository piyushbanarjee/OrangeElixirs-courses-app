export const GUEST_CACHE_UID = 'guest';

export function resolveCacheUid(uid) {
  const normalized = typeof uid === 'string' ? uid.trim() : '';
  return normalized || GUEST_CACHE_UID;
}

export function pdfCacheIndexKey(uid) {
  return `pdf_cache_index:${resolveCacheUid(uid)}`;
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

export function createAsyncMutex() {
  const queues = new Map();
  return {
    run(key, task) {
      const k = resolveCacheUid(key);
      const prev = queues.get(k) || Promise.resolve();
      const next = prev.catch(() => {}).then(task);
      const tail = next.then(() => undefined, () => undefined);
      queues.set(k, tail);
      tail.then(() => {
        if (queues.get(k) === tail) queues.delete(k);
      });
      return next;
    },
  };
}

export function createSerializedIndexUpdater({ mutex = createAsyncMutex(), readIndex, writeIndex }) {
  return (uid, updater) => {
    const cacheUid = resolveCacheUid(uid);
    return mutex.run(cacheUid, async () => {
      const current = (await readIndex(cacheUid)) || {};
      const next = await updater({ ...current });
      if (next && typeof next === 'object') {
        await writeIndex(cacheUid, next);
        return next;
      }
      return current;
    });
  };
}
