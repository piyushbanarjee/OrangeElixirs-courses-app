import { useState, useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { studentApi } from '../services/studentApi';

const COURSE_CACHE_TTL_MS = 60000;
const courseCache = new Map();

export function invalidateCourseCache(courseId) {
  if (courseId) courseCache.delete(courseId);
  else courseCache.clear();
}

export function useCourse(courseId) {
  const initial = courseId ? courseCache.get(courseId) : null;
  const [course, setCourse] = useState(initial?.course || null);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState('');
  const [clockOffset, setClockOffset] = useState(initial?.clockOffset || 0);
  const [forceVersion, setForceVersion] = useState(0);
  const lastLoadedVersion = useRef(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    setError('');
    if (!courseId) {
      setLoading(false);
      setError('Please select a course from your library.');
      return undefined;
    }

    const forced = forceVersion > lastLoadedVersion.current;
    const cached = courseCache.get(courseId);
    if (!forced && cached && Date.now() - cached.savedAt < COURSE_CACHE_TTL_MS) {
      setCourse(cached.course);
      setClockOffset(cached.clockOffset);
      setLoading(false);
      return undefined;
    }

    if (!cached?.course) setLoading(true);
    lastLoadedVersion.current = forceVersion;

    studentApi(`/courses/${encodeURIComponent(courseId)}`)
      .then(result => {
        if (!active) return;
        const offset = Date.parse(result.serverNow) - Date.now();
        courseCache.set(courseId, {
          course: result.course,
          clockOffset: Number.isFinite(offset) ? offset : 0,
          savedAt: Date.now(),
        });
        setCourse(result.course);
        setClockOffset(Number.isFinite(offset) ? offset : 0);
      })
      .catch(e => {
        if (!active) return;
        if (!courseCache.get(courseId)?.course) setCourse(null);
        setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [courseId, forceVersion]));

  const reload = useCallback(() => {
    invalidateCourseCache(courseId);
    setForceVersion(v => v + 1);
  }, [courseId]);

  return { course, loading, error, clockOffset, reload };
}
