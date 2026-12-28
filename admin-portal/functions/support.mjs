import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError, plainText, requireValue } from './domain.mjs';

export const SUPPORT_CATEGORIES = ['billing', 'access', 'content', 'account', 'grievance', 'other'];
export const SUPPORT_STATUSES = ['open', 'awaiting_user', 'resolved'];
export const SUPPORT_MAX_DAILY_USER_TICKETS = 5;
export const SUPPORT_MAX_SUBJECT_LEN = 120;
export const SUPPORT_MAX_BODY_LEN = 4000;
export const SUPPORT_MAX_CONTACT_LEN = 254;
export const SUPPORT_MAX_NOTE_LEN = 2000;
export const SUPPORT_DEFAULT_RETENTION_DAYS = 90;
export const SUPPORT_GUEST_IP_LIMIT_PER_HOUR = 5;
export const SUPPORT_GUEST_CONTACT_LIMIT_PER_DAY = 3;
export const SUPPORT_GUEST_LOOKUP_LIMIT_PER_HOUR = 20;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function generateTicketNumber() {
  return `SUP-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export function generateAccessCode() {
  return randomBytes(6).toString('hex').toUpperCase();
}

export function hashAccessCode(code) {
  const normalized = String(code || '').trim().toUpperCase();
  return createHash('sha256').update(`support-code:${normalized}`).digest('hex');
}

export function verifyAccessCode(code, expectedHash) {
  if (typeof code !== 'string' || typeof expectedHash !== 'string' || !code.trim() || !/^[a-f0-9]{64}$/.test(expectedHash)) {
    return false;
  }
  const actual = Buffer.from(hashAccessCode(code), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function hashRateKey(prefix, value) {
  const digest = createHash('sha256').update(String(value || '').trim().toLowerCase()).digest('hex').slice(0, 32);
  return `${prefix}_${digest}`;
}

export function rejectAttachments(attachments) {
  const empty = attachments === undefined || attachments === null || (Array.isArray(attachments) && attachments.length === 0);
  requireValue(empty, 'File attachments are not supported yet.');
}

export function validateSupportCategory(value) {
  const category = typeof value === 'string' ? value.trim().toLowerCase() : '';
  requireValue(SUPPORT_CATEGORIES.includes(category), 'Choose a valid support category.');
  return category;
}

export function validateSupportStatus(value) {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : '';
  requireValue(SUPPORT_STATUSES.includes(status), 'Choose a valid ticket status.');
  return status;
}

export function validateTicketInput({ category, subject, body, contact, attachments } = {}, { requireContact = false } = {}) {
  rejectAttachments(attachments);
  const validCategory = validateSupportCategory(category);
  const validSubject = plainText(subject, 'Subject', SUPPORT_MAX_SUBJECT_LEN, true);
  const validBody = plainText(body, 'Message', SUPPORT_MAX_BODY_LEN, true);
  let normalizedContact = null;
  if (requireContact || (contact !== undefined && contact !== null && String(contact).trim() !== '')) {
    const rawContact = plainText(contact, 'Reply email', SUPPORT_MAX_CONTACT_LEN, requireContact).toLowerCase();
    requireValue(EMAIL_PATTERN.test(rawContact), 'Enter a valid reply email address.');
    normalizedContact = rawContact;
  }
  return {
    category: validCategory,
    subject: validSubject,
    body: validBody,
    contact: normalizedContact,
  };
}

export function validateReplyBody(body, attachments) {
  rejectAttachments(attachments);
  return plainText(body, 'Reply', SUPPORT_MAX_BODY_LEN, true);
}

export function validateInternalNote(body) {
  return plainText(body, 'Internal note', SUPPORT_MAX_NOTE_LEN, true);
}

export function validateRetentionDays(value) {
  requireValue(Number.isInteger(value) && value >= 7 && value <= 3650, 'Retention period must be between 7 and 3,650 days.');
  return value;
}

export function computeDueAtIso(category, createdAtMs = Date.now()) {
  const slaHours = category === 'grievance' ? 24 : 48;
  return new Date(createdAtMs + slaHours * HOUR_MS).toISOString();
}

export function isTicketUnreadForUser(ticket) {
  if (!ticket || !ticket.lastStaffReplyAt) return false;
  const staffMs = Date.parse(ticket.lastStaffReplyAt);
  if (!Number.isFinite(staffMs)) return false;
  const readMs = ticket.lastUserReadAt ? Date.parse(ticket.lastUserReadAt) : 0;
  return !Number.isFinite(readMs) || staffMs > readMs;
}

export function sanitizeTicketForUser(id, data) {
  if (!data) return null;
  return {
    id,
    ticketNumber: data.ticketNumber || id,
    category: data.category || 'other',
    subject: data.subject || '',
    status: data.status || 'open',
    createdAt: data.createdAt || null,
    lastMessageAt: data.lastMessageAt || data.createdAt || null,
    dueAt: data.dueAt || null,
    resolvedAt: data.resolvedAt || null,
    lastMessageSender: data.lastMessageSender || 'user',
    lastStaffReplyAt: data.lastStaffReplyAt || null,
    lastUserReadAt: data.lastUserReadAt || null,
    unread: isTicketUnreadForUser(data),
    contact: data.contact || null,
  };
}

export function sanitizeTicketForAdmin(id, data) {
  if (!data) return null;
  const { accessCodeHash: _hash, ...rest } = data;
  return {
    id,
    ...rest,
    ticketNumber: data.ticketNumber || id,
    category: data.category || 'other',
    subject: data.subject || '',
    status: data.status || 'open',
    isGuest: !data.uid,
    createdAt: data.createdAt || null,
    lastMessageAt: data.lastMessageAt || data.createdAt || null,
    dueAt: data.dueAt || null,
    resolvedAt: data.resolvedAt || null,
  };
}

export function sanitizeMessage(id, data) {
  if (!data) return null;
  return {
    id,
    sender: data.sender === 'staff' ? 'staff' : 'user',
    body: typeof data.body === 'string' ? data.body : '',
    createdAt: data.createdAt || null,
  };
}

export async function enforceWindowRateLimit({ db, key, limit, windowMs, nowMs = Date.now(), message = 'Too many requests. Please try again later.' }) {
  const ref = db.doc(`rate_limits/${key}`);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : null;
    const windowStartMs = Number.isSafeInteger(data?.windowStartMs) ? data.windowStartMs : 0;
    const withinWindow = windowStartMs > 0 && nowMs - windowStartMs < windowMs;
    const currentCount = withinWindow && Number.isInteger(data?.count) ? data.count : 0;
    if (currentCount >= limit) {
      throw new AppError(429, message);
    }
    tx.set(ref, {
      count: currentCount + 1,
      windowStartMs: withinWindow ? windowStartMs : nowMs,
      updatedAt: new Date(nowMs).toISOString(),
    });
  });
}

export async function purgeExpiredResolvedTickets({ db, now = Date.now, batchSize = 25, logger = console }) {
  const settingsSnap = await db.doc('support_settings/config').get();
  const configuredDays = settingsSnap.exists ? settingsSnap.data()?.retentionDays : null;
  const retentionDays = Number.isInteger(configuredDays) && configuredDays >= 7 && configuredDays <= 3650
    ? configuredDays
    : SUPPORT_DEFAULT_RETENTION_DAYS;
  const cutoffIso = new Date(now() - retentionDays * DAY_MS).toISOString();
  const snap = await db.collection('support_tickets')
    .where('status', '==', 'resolved')
    .where('resolvedAt', '<=', cutoffIso)
    .limit(batchSize)
    .get();

  let deleted = 0;
  for (const docSnap of snap.docs) {
    try {
      await db.recursiveDelete(docSnap.ref);
      deleted += 1;
    } catch (error) {
      logger.error?.('Resolved ticket retention cleanup failed', { id: docSnap.id, message: error?.message || String(error) });
    }
  }
  return { deleted, retentionDays, cutoffIso };
}
