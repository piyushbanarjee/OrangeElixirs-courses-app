import { useState, useCallback, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { auth } from '../config/firebase';
import { PUBLIC_COURSE_URL } from '../config/publicEndpoints';
import { studentApi } from '../services/studentApi';

const COURSE_CACHE_TTL_MS = 60000;
const PUBLIC_COURSE_CACHE_TTL_MS = 300000;
const courseCache = new Map();

function cacheKeyFor(courseId, uid) {
  return `${uid || 'guest'}:${courseId}`;
}

function normalizePublicCourse(data, fallbackCourseId) {
  const chapters = Array.isArray(data?.chapters) ? data.chapters : [];
  return {
    id: data?.id || fallbackCourseId,
    title: data?.title || 'Course',
    description: data?.description || '',
    priceText: typeof data?.priceText === 'string' ? data.priceText : '',
    status: 'published',
    modules: chapters.map((ch, idx) => ({
      id: ch.id,
      title: ch.title || '',
      pages: Number.isInteger(ch.pages) && ch.pages > 0 ? ch.pages : null,
      isFree: Boolean(ch.isFree),
      order: idx,
      hasPdf: true,
      locked: !ch.isFree,
      freePdfUrl: ch.freePdfUrl || null,
      mediaVersion: ch.mediaVersion || null,
    })),
    access: {
      state: 'not_enrolled',
      expiresAt: null,
      accessDays: null,
      autoRenewing: null,
      billingIssue: false,
    },
  };
}

export function invalidateCourseCache(courseId) {
  if (!courseId) {
    courseCache.clear();
    return;
  }
  for (const key of [...courseCache.keys()]) {
    if (key.endsWith(`:${courseId}`)) courseCache.delete(key);
  }
}

export async function fetchPublicCourse(courseId = 'orange-elixirs-course') {
  const response = await fetch(PUBLIC_COURSE_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error('Could not load course details. Please check your connection and retry.');
  }
  const data = await response.json();
  return normalizePublicCourse(data, courseId);
}

export function useCourse(courseId) {
  const uid = auth.currentUser?.uid || '';
  const key = courseId ? cacheKeyFor(courseId, uid) : '';
  const initial = key ? courseCache.get(key) : null;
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

    const activeUid = uid;
    const activeKey = cacheKeyFor(courseId, activeUid);
    const ttlMs = activeUid ? COURSE_CACHE_TTL_MS : PUBLIC_COURSE_CACHE_TTL_MS;
    const forced = forceVersion > lastLoadedVersion.current;
    const cached = courseCache.get(activeKey);
    if (!forced && cached && Date.now() - cached.savedAt < ttlMs) {
      setCourse(cached.course);
      setClockOffset(cached.clockOffset);
      setLoading(false);
      return undefined;
    }

    if (!cached?.course) setLoading(true);
    lastLoadedVersion.current = forceVersion;

    const loadPromise = activeUid
      ? studentApi(`/courses/${encodeURIComponent(courseId)}`).then(result => {
          const offset = Date.parse(result.serverNow) - Date.now();
          return { course: result.course, clockOffset: Number.isFinite(offset) ? offset : 0 };
        })
      : fetchPublicCourse(courseId).then(publicCourse => ({ course: publicCourse, clockOffset: 0 }));

    loadPromise
      .then(result => {
        if (!active) return;
        courseCache.set(activeKey, {
          course: result.course,
          clockOffset: result.clockOffset,
          savedAt: Date.now(),
        });
        setCourse(result.course);
        setClockOffset(result.clockOffset);
      })
      .catch(e => {
        if (!active) return;
        if (!courseCache.get(activeKey)?.course) setCourse(null);
        setError(e.message || 'Could not load course details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [courseId, forceVersion, uid]));

  const reload = useCallback(() => {
    invalidateCourseCache(courseId);
    setForceVersion(v => v + 1);
  }, [courseId]);

  return { course, loading, error, clockOffset, reload };
}
