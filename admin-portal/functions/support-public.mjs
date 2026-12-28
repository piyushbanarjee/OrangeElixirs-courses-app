import express from 'express';
import { randomUUID } from 'node:crypto';
import { AppError, requireValue } from './domain.mjs';
import {
  SUPPORT_GUEST_CONTACT_LIMIT_PER_DAY,
  SUPPORT_GUEST_IP_LIMIT_PER_HOUR,
  SUPPORT_GUEST_LOOKUP_LIMIT_PER_HOUR,
  computeDueAtIso,
  enforceWindowRateLimit,
  generateAccessCode,
  generateTicketNumber,
  hashAccessCode,
  hashRateKey,
  sanitizeMessage,
  sanitizeTicketForUser,
  validateReplyBody,
  validateTicketInput,
  verifyAccessCode,
} from './support.mjs';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function clientIp(req) {
  const forwarded = req.get?.('x-forwarded-for') || '';
  const first = forwarded.split(',')[0]?.trim();
  return first || req.ip || 'unknown';
}

export function createPublicSupportApi({
  db,
  appCheck = null,
  enforceAppCheck = false,
  now = Date.now,
  logger = console,
}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use((req, res, next) => {
    (async () => {
      if (enforceAppCheck) {
        const token = req.get('x-firebase-appcheck') || '';
        requireValue(token && typeof appCheck?.verifyToken === 'function', 'App integrity check failed. Update the app and retry.', 401);
        try {
          await appCheck.verifyToken(token);
        } catch {
          throw new AppError(401, 'App integrity check failed. Update the app and retry.');
        }
      }
    })().then(() => next(), next);
  });
  app.use(express.json({ limit: '16kb' }));
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  const findVerifiedGuestTicket = async (rawTicketNumber, rawAccessCode) => {
    const ticketNumber = typeof rawTicketNumber === 'string' ? rawTicketNumber.trim().toUpperCase() : '';
    const accessCode = typeof rawAccessCode === 'string' ? rawAccessCode.trim() : '';
    requireValue(/^SUP-[A-F0-9]{6}$/.test(ticketNumber) && accessCode.length >= 6 && accessCode.length <= 64,
      'Invalid ticket number or access code.', 403);
    const snap = await db.collection('support_tickets')
      .where('ticketNumber', '==', ticketNumber)
      .limit(1)
      .get();
    if (snap.empty) throw new AppError(403, 'Invalid ticket number or access code.');
    const docSnap = snap.docs[0];
    const data = docSnap.data();
    if (data?.uid || !verifyAccessCode(accessCode, data?.accessCodeHash)) {
      throw new AppError(403, 'Invalid ticket number or access code.');
    }
    return { docSnap, data };
  };

  app.post('/tickets', route(async (req, res) => {
    const time = now();
    const input = validateTicketInput(req.body, { requireContact: true });
    const ip = clientIp(req);
    await enforceWindowRateLimit({
      db,
      key: hashRateKey('sup_guest_ip', ip),
      limit: SUPPORT_GUEST_IP_LIMIT_PER_HOUR,
      windowMs: HOUR_MS,
      nowMs: time,
      message: 'Too many support requests from this network. Please try again later.',
    });
    await enforceWindowRateLimit({
      db,
      key: hashRateKey('sup_guest_contact', input.contact),
      limit: SUPPORT_GUEST_CONTACT_LIMIT_PER_DAY,
      windowMs: DAY_MS,
      nowMs: time,
      message: 'Daily support request limit reached for this email address.',
    });

    const ticketNumber = generateTicketNumber();
    const accessCode = generateAccessCode();
    const accessCodeHash = hashAccessCode(accessCode);
    const nowIso = new Date(time).toISOString();
    const ticketRef = db.collection('support_tickets').doc();
    const messageRef = db.doc(`support_tickets/${ticketRef.id}/messages/${randomUUID()}`);
    const ticketData = {
      ticketNumber,
      category: input.category,
      subject: input.subject,
      status: 'open',
      createdAt: nowIso,
      lastMessageAt: nowIso,
      dueAt: computeDueAtIso(input.category, time),
      resolvedAt: null,
      lastMessageSender: 'user',
      lastStaffReplyAt: null,
      lastUserReadAt: nowIso,
      uid: null,
      contact: input.contact,
      accessCodeHash,
    };
    const messageData = {
      sender: 'user',
      body: input.body,
      createdAt: nowIso,
    };
    await db.runTransaction(async tx => {
      tx.create(ticketRef, ticketData);
      tx.create(messageRef, messageData);
    });
    res.status(201).json({
      ticketNumber,
      accessCode,
      ticket: sanitizeTicketForUser(ticketRef.id, ticketData),
      message: sanitizeMessage(messageRef.id, messageData),
    });
  }));

  app.post('/tickets/lookup', route(async (req, res) => {
    const time = now();
    const ip = clientIp(req);
    const ticketHint = String(req.body?.ticketNumber || '').trim().toUpperCase();
    await enforceWindowRateLimit({
      db,
      key: hashRateKey('sup_guest_lookup', `${ip}:${ticketHint}`),
      limit: SUPPORT_GUEST_LOOKUP_LIMIT_PER_HOUR,
      windowMs: HOUR_MS,
      nowMs: time,
      message: 'Too many lookup attempts. Please try again later.',
    });
    const { docSnap, data } = await findVerifiedGuestTicket(req.body?.ticketNumber, req.body?.accessCode);
    const msgSnap = await db.collection(`support_tickets/${docSnap.id}/messages`)
      .orderBy('createdAt', 'asc')
      .limit(200)
      .get();
    const messages = msgSnap.docs.map(d => sanitizeMessage(d.id, d.data()));
    res.json({
      ticket: sanitizeTicketForUser(docSnap.id, data),
      messages,
    });
  }));

  app.post('/tickets/reply', route(async (req, res) => {
    const time = now();
    const ip = clientIp(req);
    const ticketHint = String(req.body?.ticketNumber || '').trim().toUpperCase();
    await enforceWindowRateLimit({
      db,
      key: hashRateKey('sup_guest_lookup', `${ip}:${ticketHint}`),
      limit: SUPPORT_GUEST_LOOKUP_LIMIT_PER_HOUR,
      windowMs: HOUR_MS,
      nowMs: time,
      message: 'Too many reply attempts. Please try again later.',
    });
    const replyBody = validateReplyBody(req.body?.body, req.body?.attachments);
    const { docSnap, data } = await findVerifiedGuestTicket(req.body?.ticketNumber, req.body?.accessCode);
    const nowIso = new Date(time).toISOString();
    const ticketRef = db.doc(`support_tickets/${docSnap.id}`);
    const messageRef = db.doc(`support_tickets/${docSnap.id}/messages/${randomUUID()}`);
    const messageData = {
      sender: 'user',
      body: replyBody,
      createdAt: nowIso,
    };
    const nextStatus = data.status === 'resolved' || data.status === 'awaiting_user' ? 'open' : (data.status || 'open');
    await db.runTransaction(async tx => {
      tx.create(messageRef, messageData);
      tx.update(ticketRef, {
        status: nextStatus,
        lastMessageAt: nowIso,
        lastMessageSender: 'user',
        lastUserReadAt: nowIso,
        ...(nextStatus === 'open' ? { resolvedAt: null } : {}),
      });
    });
    res.status(201).json({
      ticket: sanitizeTicketForUser(docSnap.id, {
        ...data,
        status: nextStatus,
        lastMessageAt: nowIso,
        lastMessageSender: 'user',
        lastUserReadAt: nowIso,
        ...(nextStatus === 'open' ? { resolvedAt: null } : {}),
      }),
      message: sanitizeMessage(messageRef.id, messageData),
    });
  }));

  app.use((req, res) => res.status(404).json({ error: 'This operation is unavailable.' }));
  app.use((error, req, res, next) => {
    if (!error.status || error.status >= 500) {
      logger.error?.('Public support API error', { requestId: randomUUID(), message: error.message });
    }
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Could not complete your support request. Please try again.' });
  });
  return app;
}
