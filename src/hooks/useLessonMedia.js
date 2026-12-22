import { useEffect, useState } from 'react';
import { auth } from '../config/firebase';
import { studentApi } from '../services/studentApi';
import { cacheChapterPdf, getCachedChapterPdf, removeCachedChapterPdf } from '../services/pdfCache';

export function useLessonMedia(courseId, moduleId, kind = 'video', enabled = true) {
  const [media, setMedia] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    let timer;
    setMedia(null);
    setError('');
    if (!enabled || !courseId || !moduleId) {
      setLoading(false);
      return undefined;
    }

    const uid = auth.currentUser?.uid || '';

    const load = async (refresh = false) => {
      if (!refresh) setLoading(true);
      try {
        const result = await studentApi(
          `/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}/media?kind=${kind}`,
        );
        if (!active) return;

        if (kind === 'pdf' && result?.pdfUrl && uid) {
          const cached = await getCachedChapterPdf(uid, courseId, moduleId, result.mediaVersion);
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
              uid,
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
        if (kind === 'pdf' && uid) {
          if (e?.status === 401 || e?.status === 403 || e?.status === 404) {
            await removeCachedChapterPdf(uid, courseId, moduleId);
          } else if (!e?.status) {
            const cached = await getCachedChapterPdf(uid, courseId, moduleId);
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
  }, [courseId, moduleId, kind, enabled, version]);

  return {
    media: media?.moduleId === moduleId && media?.courseId === courseId && media?.kind === kind ? media : null,
    loading,
    error,
    retry: () => setVersion(v => v + 1),
  };
}
