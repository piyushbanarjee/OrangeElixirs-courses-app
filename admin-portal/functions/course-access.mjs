import { AppError, requireValue } from './domain.mjs';

export function accessState(enrollment, now = Date.now()) {
  if (!enrollment) return 'not_enrolled';
  if (enrollment.status === 'revoked' || enrollment.status === 'refunded') return 'revoked';
  if (enrollment.status !== 'active') return 'unavailable';
  const expires = Date.parse(enrollment.expiresAt);
  return Number.isFinite(expires) && expires > now ? 'active' : 'expired';
}

export function courseMetadata(courseId, course, enrollment, now = Date.now()) {
  const modules = Array.isArray(course.modules) ? course.modules : [];
  const configured = Number.isSafeInteger(course.pricePaise) && course.pricePaise >= 0 &&
    Number.isInteger(course.accessDays) && course.accessDays > 0 && course.accessDays <= 3650;
  return {
    id: courseId, title: course.title || 'Course', description: course.description || '', category: course.category || 'FOUNDATION',
    duration: course.duration || `${modules.length} lessons`, status: course.status || 'published',
    pricePaise: configured ? course.pricePaise : null, currency: course.currency || 'INR', accessDays: configured || course.storeBilling ? course.accessDays ?? 30 : null,
    enrollmentOpen: configured && (!course.status || course.status === 'published'),
    modules: modules.map(m => ({ id: m.id, title: m.title, duration: m.duration || '', hasVideo: Boolean(m.videoUrl), hasPdf: Boolean(m.pdfUrl) })),
    access: { state: accessState(enrollment, now), expiresAt: enrollment?.expiresAt || null, accessDays: enrollment?.accessDays || null },
  };
}
