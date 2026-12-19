import { createHmac } from 'node:crypto';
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
    // Explicit allowlists keep URLs, Bunny identifiers and future private fields off the catalog.
    modules: modules.map(m => ({ id: m.id, title: m.title, duration: m.duration || '', hasVideo: Boolean(m.videoUrl), hasPdf: Boolean(m.pdfUrl) })),
    access: { state: accessState(enrollment, now), expiresAt: enrollment?.expiresAt || null, accessDays: enrollment?.accessDays || null },
  };
}

export function createMediaSigner(zones, now = Date.now) {
  return (rawUrl, expiresAt) => {
    let target;
    try { target = new URL(rawUrl); } catch { throw new AppError(503, 'This lesson file is not configured correctly.'); }
    requireValue(target.protocol === 'https:' && !target.username && !target.password && !target.search && !target.hash,
      'This lesson needs a permanent HTTPS Bunny address without a token.', 503);
    const zone = zones.find(z => z.host && z.host === target.hostname && (!target.port || target.port === '443'));
    requireValue(zone?.key && zone.key !== 'disabled', 'Protected media delivery is not connected yet. Please try again later.', 503);
    const expires = Math.floor(Math.min(expiresAt, now() + 15 * 60000) / 1000);
    requireValue(expires > Math.floor(now() / 1000), 'Your course access has expired.', 403);
    const streaming = /\.(m3u8|mpd)$/i.test(target.pathname);
    const directory = target.pathname.slice(0, target.pathname.lastIndexOf('/') + 1);
    requireValue(!streaming || directory !== '/', 'Place each streaming lesson in its own Bunny directory.', 503);
    const signaturePath = streaming ? directory : target.pathname;
    const signingData = streaming ? `token_path=${directory}` : '';
    const token = `HS256-${createHmac('sha256', zone.key).update(`${signaturePath}${expires}${signingData}`).digest('base64url')}`;
    // Path tokens propagate to relative HLS/DASH segment URLs.
    const url = streaming
      ? `${target.origin}/bcdn_token=${token}&expires=${expires}&token_path=${encodeURIComponent(directory)}${target.pathname}`
      : `${target.origin}${target.pathname}?token=${token}&expires=${expires}`;
    return { url, expiresAt: new Date(expires * 1000).toISOString() };
  };
}
