import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import {
  chapterCacheKey,
  isCachedEntryValid,
  pdfCacheIndexKey,
  shouldInvalidateCacheEntry,
} from '../domain/pdfCacheLogic.mjs';

const ROOT_CACHE_DIR = 'chapter_pdfs';

const safePart = value => String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'item';

function userDir(uid) {
  return new Directory(Paths.cache, ROOT_CACHE_DIR, safePart(uid));
}

async function readIndex(uid) {
  if (!uid) return {};
  try {
    const raw = await AsyncStorage.getItem(pdfCacheIndexKey(uid));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeIndex(uid, index) {
  if (!uid) return;
  try {
    await AsyncStorage.setItem(pdfCacheIndexKey(uid), JSON.stringify(index));
  } catch {
  }
}

export async function removeCachedChapterPdf(uid, courseId, moduleId) {
  if (!uid || !courseId || !moduleId) return;
  const index = await readIndex(uid);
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
    await writeIndex(uid, index);
  }
}

export async function getCachedChapterPdf(uid, courseId, moduleId, expectedVersion = null) {
  if (!uid || !courseId || !moduleId) return null;
  const index = await readIndex(uid);
  const key = chapterCacheKey(courseId, moduleId);
  const entry = index[key];
  if (!entry) return null;

  if (expectedVersion && shouldInvalidateCacheEntry(entry, expectedVersion)) {
    await removeCachedChapterPdf(uid, courseId, moduleId);
    return null;
  }

  let fileExists = false;
  try {
    fileExists = new File(entry.fileUri).exists;
  } catch {
    fileExists = false;
  }
  if (!fileExists) {
    await removeCachedChapterPdf(uid, courseId, moduleId);
    return null;
  }

  if (!isCachedEntryValid(entry, Date.now())) {
    await removeCachedChapterPdf(uid, courseId, moduleId);
    return null;
  }

  return entry;
}

export async function cacheChapterPdf({ uid, courseId, moduleId, signedUrl, mediaVersion, isFree, accessExpiresAt }) {
  if (!uid || !courseId || !moduleId || !signedUrl) return null;
  const dir = userDir(uid);
  dir.create({ intermediates: true, idempotent: true });

  const key = chapterCacheKey(courseId, moduleId);
  const index = await readIndex(uid);
  const previous = index[key];
  const versionSlug = safePart(mediaVersion || 'v1');
  const fileName = `${safePart(courseId)}_${safePart(moduleId)}_${versionSlug}.pdf`;
  const target = new File(dir, fileName);

  if (previous?.fileUri && previous.fileUri !== target.uri) {
    try {
      const stale = new File(previous.fileUri);
      if (stale.exists) stale.delete();
    } catch {
    }
  }

  try {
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
    index[key] = nextEntry;
    await writeIndex(uid, index);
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
  if (!uid) return;
  try {
    const dir = userDir(uid);
    if (dir.exists) dir.delete();
  } catch {
  }
  try {
    await AsyncStorage.removeItem(pdfCacheIndexKey(uid));
  } catch {
  }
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
