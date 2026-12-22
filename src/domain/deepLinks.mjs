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
  if (item.postId) {
    return {
      name: 'Main',
      params: {
        screen: 'Forum',
        params: {
          postId: item.postId,
          ...(item.commentId ? { commentId: item.commentId } : {}),
        },
      },
    };
  }
  return null;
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
  const parts = rawPath.split('/').filter(Boolean).map(p => decodeURIComponent(p));
  if (!parts.length) return null;

  if (parts[0] === 'notifications') {
    return { name: 'Notifications' };
  }
  if (parts[0] === 'forum' && parts[1]) {
    return resolveNotificationTarget({
      postId: parts[1],
      commentId: parsed.searchParams.get('commentId') || undefined,
    });
  }
  if (parts[0] === 'courses' && parts[1]) {
    const chapterIndex = parts.indexOf('chapters');
    const moduleId = chapterIndex !== -1 ? parts[chapterIndex + 1] : (parsed.searchParams.get('moduleId') || undefined);
    return resolveNotificationTarget({ courseId: parts[1], moduleId });
  }
  return null;
}
