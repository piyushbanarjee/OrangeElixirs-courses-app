import { createHash } from 'node:crypto';

export function testerEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}

export function testerGrantRef(db, email) {
  return db.doc('tester_grants/' + createHash('sha256').update(email).digest('hex'));
}

export function applyTesterGrant(purchase, grant, courseId, now) {
  if (!grant || grant.courseId !== courseId || grant.revokedAtMs ||
      !Number.isSafeInteger(grant.expiresAtMs) || grant.expiresAtMs <= now) return purchase;
  if (purchase?.status === 'active' && Date.parse(purchase.expiresAt) >= grant.expiresAtMs) return purchase;
  return { status: 'active', source: 'tester', expiresAt: new Date(grant.expiresAtMs).toISOString() };
}
