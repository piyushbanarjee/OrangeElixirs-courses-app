import { useEffect, useState } from 'react';
import { studentApi } from '../services/studentApi';

export function useLessonMedia(courseId, moduleId, kind = 'video', enabled = true) {
  const [media, setMedia] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState(''), [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true, timer;
    setMedia(null); setError('');
    if (!enabled || !courseId || !moduleId) { setLoading(false); return; }
    const load = async (refresh = false) => {
      if (!refresh) setLoading(true);
      try {
        const result = await studentApi(`/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}/media?kind=${kind}`);
        if (!active) return;
        setMedia({ ...result, moduleId, courseId, kind }); setError('');
        if (kind !== 'pdf') {
          timer = setTimeout(() => load(true), Math.max(1000, (result.expiresInSeconds - 30) * 1000));
        }
      } catch (e) { if (active) { setMedia(null); setError(e.message); } }
      finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [courseId, moduleId, kind, enabled, version]);
  return { media: media?.moduleId === moduleId && media?.courseId === courseId && media?.kind === kind ? media : null, loading, error, retry: () => setVersion(v => v + 1) };
}
