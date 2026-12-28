import { useEffect, useState } from 'react';
import { auth } from '../config/firebase';
import { fetchPublicCourse } from './useCourse';
import { studentApi } from '../services/studentApi';
import { resolveCacheUid } from '../domain/pdfCacheLogic.mjs';
import { cacheChapterPdf, getCachedChapterPdf, removeCachedChapterPdf } from '../services/pdfCache';

export function useLessonMedia(courseId, moduleId, kind = 'video', enabled = true, guestHints = null) {
  const [media, setMedia] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const hintFreePdfUrl = guestHints?.freePdfUrl || null;
  const hintMediaVersion = guestHints?.mediaVersion || null;

  useEffect(() => {
    let active = true;
    let timer;
    setMedia(null);
    setError('');
    if (!enabled || !courseId || !moduleId) {
      setLoading(false);
      return undefined;
    }

    const signedInUid = auth.currentUser?.uid || '';
    const cacheUid = resolveCacheUid(signedInUid);

    const loadGuestFreePdf = async () => {
      let freePdfUrl = hintFreePdfUrl;
      let mediaVersion = hintMediaVersion;
      if (!freePdfUrl) {
        const publicCourse = await fetchPublicCourse(courseId);
        if (!active) return;
        const chapter = publicCourse?.modules?.find(m => m.id === moduleId);
        if (!chapter?.isFree || !chapter?.freePdfUrl) {
          setMedia(null);
          setError('Subscribe to unlock this chapter.');
          return;
        }
        freePdfUrl = chapter.freePdfUrl;
        mediaVersion = chapter.mediaVersion || mediaVersion;
      }

      const cached = await getCachedChapterPdf(cacheUid, courseId, moduleId, mediaVersion);
      if (!active) return;
      if (cached) {
        setMedia({
          pdfUrl: cached.fileUri,
          mediaVersion: cached.mediaVersion,
          isFree: true,
          accessExpiresAt: null,
          isOfflineCopy: true,
          offlineFallback: false,
          cachedAt: cached.savedAt,
          moduleId,
          courseId,
          kind,
        });
        setError('');
        return;
      }

      const stored = await cacheChapterPdf({
        uid: cacheUid,
        courseId,
        moduleId,
        signedUrl: freePdfUrl,
        mediaVersion: mediaVersion || 'v1',
        isFree: true,
        accessExpiresAt: null,
      });
      if (!active) return;
      setMedia({
        pdfUrl: stored?.fileUri || freePdfUrl,
        mediaVersion: mediaVersion || 'v1',
        isFree: true,
        accessExpiresAt: null,
        isOfflineCopy: Boolean(stored),
        offlineFallback: false,
        cachedAt: stored?.savedAt || null,
        moduleId,
        courseId,
        kind,
      });
      setError('');
    };

    const load = async (refresh = false) => {
      if (!refresh) setLoading(true);
      try {
        if (!signedInUid) {
          if (kind !== 'pdf') {
            setMedia(null);
            setError('Subscribe to unlock this lesson.');
            return;
          }
          await loadGuestFreePdf();
          return;
        }

        const result = await studentApi(
          `/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}/media?kind=${kind}`,
        );
        if (!active) return;

        if (kind === 'pdf' && result?.pdfUrl) {
          const cached = await getCachedChapterPdf(cacheUid, courseId, moduleId, result.mediaVersion);
          if (!active) return;
          if (cached) {
            setMedia({
              ...result,
              pdfUrl: cached.fileUri,
              isOfflineCopy: true,
              offlineFallback: false,
              cachedAt: cached.savedAt,
              moduleId,
              courseId,
              kind,
            });
          } else {
            const stored = await cacheChapterPdf({
              uid: cacheUid,
              courseId,
              moduleId,
              signedUrl: result.pdfUrl,
              mediaVersion: result.mediaVersion,
              isFree: result.isFree,
              accessExpiresAt: result.accessExpiresAt,
            });
            if (!active) return;
            setMedia({
              ...result,
              pdfUrl: stored?.fileUri || result.pdfUrl,
              isOfflineCopy: Boolean(stored),
              offlineFallback: false,
              cachedAt: stored?.savedAt || null,
              moduleId,
              courseId,
              kind,
            });
          }
          setError('');
          return;
        }

        setMedia({ ...result, moduleId, courseId, kind });
        setError('');
        if (kind !== 'pdf') {
          timer = setTimeout(() => load(true), Math.max(1000, (result.expiresInSeconds - 30) * 1000));
        }
      } catch (e) {
        if (!active) return;
        if (kind === 'pdf') {
          if (signedInUid && (e?.status === 401 || e?.status === 403 || e?.status === 404)) {
            await removeCachedChapterPdf(cacheUid, courseId, moduleId);
          } else if (!e?.status) {
            const cached = await getCachedChapterPdf(cacheUid, courseId, moduleId);
            if (!active) return;
            if (cached) {
              setMedia({
                pdfUrl: cached.fileUri,
                mediaVersion: cached.mediaVersion,
                isFree: cached.isFree,
                accessExpiresAt: cached.accessExpiresAt,
                validUntil: cached.accessExpiresAt,
                isOfflineCopy: true,
                offlineFallback: true,
                cachedAt: cached.savedAt,
                moduleId,
                courseId,
                kind,
              });
              setError('');
              return;
            }
          }
        }
        setMedia(null);
        setError(e.message || 'Could not load this chapter. Check your connection and retry.');
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [courseId, moduleId, kind, enabled, version, hintFreePdfUrl, hintMediaVersion]);

  return {
    media: media?.moduleId === moduleId && media?.courseId === courseId && media?.kind === kind ? media : null,
    loading,
    error,
    retry: () => setVersion(v => v + 1),
  };
}
