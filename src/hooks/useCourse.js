import { useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { studentApi } from '../services/studentApi';

export function useCourse(courseId) {
  const [course, setCourse] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [clockOffset, setClockOffset] = useState(0), [version, setVersion] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true; setLoading(true); setError('');
    if (!courseId) { setLoading(false); setError('Please select a course from your library.'); return; }
    studentApi(`/courses/${encodeURIComponent(courseId)}`).then(result => {
      if (!active) return;
      setCourse(result.course); setClockOffset(Date.parse(result.serverNow) - Date.now());
    }).catch(e => { if (active) { setCourse(null); setError(e.message); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [courseId, version]));
  return { course, loading, error, clockOffset, reload: () => setVersion(v => v + 1) };
}
