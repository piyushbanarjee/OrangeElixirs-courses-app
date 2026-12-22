export function resolveNotificationTarget(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.courseId) {
    return {
      name: 'CourseDetails',
      params: {
        courseId: item.courseId,
        ...(item.moduleId ? { initialModuleId: item.moduleId } : {}),
      },
    };
  }
  return null;
}

function safeDecode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function parseAppDeepLink(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!['orangeelixirs:', 'https:', 'http:'].includes(parsed.protocol)) return null;
  const rawPath = parsed.protocol === 'orangeelixirs:'
    ? `/${parsed.host}${parsed.pathname}`
    : parsed.pathname;
  const segments = rawPath.split('/').filter(Boolean);
  if (!segments.length) return null;
  const parts = [];
  for (const segment of segments) {
    const decoded = safeDecode(segment);
    if (decoded === null) return null;
    parts.push(decoded);
  }

  if (parts[0] === 'notifications') {
    return { name: 'Notifications' };
  }
  if (parts[0] === 'courses' && parts[1]) {
    const chapterIndex = parts.indexOf('chapters');
    const moduleId = chapterIndex !== -1 ? parts[chapterIndex + 1] : (parsed.searchParams.get('moduleId') || undefined);
    return resolveNotificationTarget({ courseId: parts[1], moduleId });
  }
  return null;
}
