import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import {
  chapterCacheKey,
  createAsyncMutex,
  isCachedEntryValid,
  pdfCacheIndexKey,
  resolveCacheUid,
  shouldInvalidateCacheEntry,
} from '../domain/pdfCacheLogic.mjs';

const ROOT_CACHE_DIR = 'chapter_pdfs';
const indexMutex = createAsyncMutex();

const safePart = value => String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'item';

function userDir(uid) {
  return new Directory(Paths.cache, ROOT_CACHE_DIR, safePart(resolveCacheUid(uid)));
}

async function readIndex(uid) {
  const cacheUid = resolveCacheUid(uid);
  try {
    const raw = await AsyncStorage.getItem(pdfCacheIndexKey(cacheUid));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeIndex(uid, index) {
  const cacheUid = resolveCacheUid(uid);
  try {
    await AsyncStorage.setItem(pdfCacheIndexKey(cacheUid), JSON.stringify(index));
  } catch {
  }
}

async function removeCachedChapterPdfUnlocked(cacheUid, courseId, moduleId) {
  const index = await readIndex(cacheUid);
  const key = chapterCacheKey(courseId, moduleId);
  const existing = index[key];
  if (existing?.fileUri) {
    try {
      const file = new File(existing.fileUri);
      if (file.exists) file.delete();
    } catch {
    }
  }
  if (key in index) {
    delete index[key];
    await writeIndex(cacheUid, index);
  }
}

export async function removeCachedChapterPdf(uid, courseId, moduleId) {
  if (!courseId || !moduleId) return;
  const cacheUid = resolveCacheUid(uid);
  return indexMutex.run(cacheUid, () => removeCachedChapterPdfUnlocked(cacheUid, courseId, moduleId));
}

export async function getCachedChapterPdf(uid, courseId, moduleId, expectedVersion = null) {
  if (!courseId || !moduleId) return null;
  const cacheUid = resolveCacheUid(uid);
  return indexMutex.run(cacheUid, async () => {
    const index = await readIndex(cacheUid);
    const key = chapterCacheKey(courseId, moduleId);
    const entry = index[key];
    if (!entry) return null;

    if (expectedVersion && shouldInvalidateCacheEntry(entry, expectedVersion)) {
      await removeCachedChapterPdfUnlocked(cacheUid, courseId, moduleId);
      return null;
    }

    let fileExists = false;
    try {
      fileExists = new File(entry.fileUri).exists;
    } catch {
      fileExists = false;
    }
    if (!fileExists) {
      await removeCachedChapterPdfUnlocked(cacheUid, courseId, moduleId);
      return null;
    }

    if (!isCachedEntryValid(entry, Date.now())) {
      await removeCachedChapterPdfUnlocked(cacheUid, courseId, moduleId);
      return null;
    }

    return entry;
  });
}

export async function cacheChapterPdf({ uid, courseId, moduleId, signedUrl, mediaVersion, isFree, accessExpiresAt }) {
  if (!courseId || !moduleId || !signedUrl) return null;
  const cacheUid = resolveCacheUid(uid);
  const dir = userDir(cacheUid);
  dir.create({ intermediates: true, idempotent: true });

  const key = chapterCacheKey(courseId, moduleId);
  const versionSlug = safePart(mediaVersion || 'v1');
  const fileName = `${safePart(courseId)}_${safePart(moduleId)}_${versionSlug}.pdf`;
  const target = new File(dir, fileName);

  try {
    // Download outside the index mutex so concurrent chapter downloads run in parallel.
    const downloaded = await File.downloadFileAsync(signedUrl, target, { idempotent: true });
    if (!downloaded?.exists) {
      throw new Error('Downloaded PDF missing');
    }
    const nextEntry = {
      fileUri: downloaded.uri,
      mediaVersion: mediaVersion || 'v1',
      isFree: Boolean(isFree),
      accessExpiresAt: accessExpiresAt || null,
      savedAt: new Date().toISOString(),
    };
    await indexMutex.run(cacheUid, async () => {
      const index = await readIndex(cacheUid);
      const previous = index[key];
      if (previous?.fileUri && previous.fileUri !== target.uri) {
        try {
          const stale = new File(previous.fileUri);
          if (stale.exists) stale.delete();
        } catch {
        }
      }
      index[key] = nextEntry;
      await writeIndex(cacheUid, index);
    });
    return nextEntry;
  } catch {
    try {
      if (target.exists) target.delete();
    } catch {
    }
    return null;
  }
}

export async function clearUserPdfCache(uid) {
  const cacheUid = resolveCacheUid(uid);
  return indexMutex.run(cacheUid, async () => {
    try {
      const dir = userDir(cacheUid);
      if (dir.exists) dir.delete();
    } catch {
    }
    try {
      await AsyncStorage.removeItem(pdfCacheIndexKey(cacheUid));
    } catch {
    }
  });
}

export async function clearAllPdfCaches() {
  try {
    const root = new Directory(Paths.cache, ROOT_CACHE_DIR);
    if (root.exists) root.delete();
  } catch {
  }
  try {
    const keys = await AsyncStorage.getAllKeys();
    const indexKeys = keys.filter(k => k.startsWith('pdf_cache_index:'));
    if (indexKeys.length) await AsyncStorage.multiRemove(indexKeys);
  } catch {
  }
}
