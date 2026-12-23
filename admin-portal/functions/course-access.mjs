import { createHash } from 'node:crypto';

export function mediaVersionForChapter(pdfUrl) {
  if (!pdfUrl || typeof pdfUrl !== 'string') return null;
  return createHash('sha256').update(pdfUrl).digest('hex').slice(0, 16);
}

export function accessState(enrollment, now = Date.now()) {
  if (!enrollment) return 'not_enrolled';
  if (enrollment.status === 'revoked' || enrollment.status === 'refunded') return 'revoked';
  if (enrollment.status !== 'active') return 'unavailable';
  const expires = Date.parse(enrollment.expiresAt);
  return Number.isFinite(expires) && expires > now ? 'active' : 'expired';
}

export function normalizeChapters(modules = []) {
  if (!Array.isArray(modules)) return [];
  return modules
    .map((m, idx) => ({
      ...m,
      isFree: Boolean(m?.isFree),
      _order: Number.isInteger(m?.order) && m.order >= 0 ? m.order : idx,
      _idx: idx,
    }))
    .sort((a, b) => a._order - b._order || a._idx - b._idx)
    .map(({ _order, _idx, ...m }, index) => ({ ...m, order: index }));
}

export function hasChapterAccess(chapter, enrollment, now = Date.now()) {
  if (!chapter) return false;
  return chapter.isFree === true || accessState(enrollment, now) === 'active';
}

export function courseMetadata(courseId, course, enrollment, now = Date.now()) {
  const modules = normalizeChapters(course.modules);
  const configured = Number.isSafeInteger(course.pricePaise) && course.pricePaise >= 0 &&
    Number.isInteger(course.accessDays) && course.accessDays > 0 && course.accessDays <= 3650;
  return {
    id: courseId, title: course.title || 'Course', description: course.description || '', category: course.category || 'FOUNDATION',
    duration: course.duration || `${modules.length} lessons`, status: course.status || 'published',
    pricePaise: configured ? course.pricePaise : null, currency: course.currency || 'INR', accessDays: configured || course.storeBilling ? course.accessDays ?? 30 : null,
    enrollmentOpen: configured && (!course.status || course.status === 'published'),
    modules: modules.map(m => ({
      id: m.id,
      title: m.title,
      duration: m.duration || '',
      isFree: m.isFree,
      order: m.order,
      hasVideo: Boolean(m.videoUrl),
      hasPdf: Boolean(m.pdfUrl),
      mediaVersion: mediaVersionForChapter(m.pdfUrl),
      locked: !hasChapterAccess(m, enrollment, now),
    })),
    access: {
      state: accessState(enrollment, now),
      expiresAt: enrollment?.expiresAt || null,
      accessDays: enrollment?.accessDays || null,
      autoRenewing: typeof enrollment?.autoRenewing === 'boolean'
        ? enrollment.autoRenewing
        : (typeof enrollment?.autoRenew === 'boolean' ? enrollment.autoRenew : null),
      billingIssue: Boolean(enrollment?.billingIssue),
    },
  };
}
