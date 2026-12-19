import { createHash, timingSafeEqual } from 'node:crypto';

const DAY_MS = 86400000;

function durationAtPurchase(course, purchasedAt) {
  const terms = Array.isArray(course.accessTerms) ? course.accessTerms : [];
  const applied = terms.reduce((latest, item) => (
    Number.isSafeInteger(item?.effectiveAtMs) && item.effectiveAtMs <= purchasedAt &&
    (!latest || item.effectiveAtMs >= latest.effectiveAtMs) ? item : latest
  ), null);
  const days = applied?.accessDays ?? course.accessDays ?? 30;
  return Number.isInteger(days) && days >= 1 && days <= 3650 ? days : 30;
}

function authorized(header, secret) {
  if (!secret || !header) return false;
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(header), digest('Bearer ' + secret));
}

export function createPurchaseWebhook({ db, secret, courseId, products, environment = 'PRODUCTION', now = Date.now }) {
  return async (req, res) => {
    if (req.method !== 'POST') return res.sendStatus(405);
    if (!authorized(req.get('authorization'), secret)) return res.sendStatus(401);

    const event = req.body?.event;
    const { type, store, product_id: product, transaction_id: transaction, app_user_id: uid } = event || {};
    if (!['NON_RENEWING_PURCHASE', 'CANCELLATION'].includes(type) ||
        !courseId || !products[store] || products[store] !== product ||
        event.environment !== environment) return res.sendStatus(204);
    if (typeof transaction !== 'string' || !transaction ||
        typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return res.sendStatus(400);

    const purchaseTime = event.purchased_at_ms;
    if (type === 'NON_RENEWING_PURCHASE' && (!Number.isSafeInteger(purchaseTime) || purchaseTime <= 0 || purchaseTime > now() + 300000)) return res.sendStatus(400);
    const purchaseId = createHash('sha256').update([environment, store, transaction].join(':')).digest('hex');
    const receipt = db.doc('store_transactions/' + purchaseId);
    const history = db.doc('users/' + uid + '/purchases/' + purchaseId);
    const access = db.doc('users/' + uid + '/enrollments/' + courseId);
    const course = db.doc('courses/' + courseId);

    try {
      await db.runTransaction(async tx => {
        const [previous, enrollment, courseSnapshot, deletion] = await tx.getAll(
          receipt, access, course, db.doc('account_deletions/' + uid),
        );
        if (deletion.exists && deletion.data().status !== 'pending') return;
        if (!courseSnapshot.exists) throw new Error('The paid course is not configured.');
        if (previous.exists && previous.data().uid !== uid) throw new Error('Transaction account mismatch.');
        if (type === 'CANCELLATION') {
          tx.set(receipt, { uid, status: 'refunded' }, { merge: true });
          if (previous.data()?.status === 'completed') tx.update(history, { status: 'refunded' });
          if (enrollment.data()?.purchaseId === purchaseId) tx.update(access, { status: 'refunded' });
          return;
        }
        if (previous.exists) return;
        const purchasedAt = new Date(purchaseTime).toISOString();
        const accessDays = durationAtPurchase(courseSnapshot.data(), purchaseTime);
        const expiry = purchaseTime + accessDays * DAY_MS;
        const expiresAt = new Date(expiry).toISOString();
        const record = {
          courseId, courseTitle: courseSnapshot.data().title, purchasedAt, expiresAt,
          accessDays, source: store, status: 'completed',
          pricePaise: event.currency === 'INR' && Number.isFinite(event.price_in_purchased_currency)
            ? Math.round(event.price_in_purchased_currency * 100) : null,
          currency: event.currency || null,
        };
        tx.create(receipt, { uid, status: 'completed' });
        tx.create(history, record);
        const existing = enrollment.data();
        if (existing?.status !== 'active' || Date.parse(existing.expiresAt) < expiry) {
          tx.set(access, { ...record, purchaseId, status: 'active' });
        }
      });
      return res.sendStatus(204);
    } catch (error) {
      console.error('Course purchase transaction failed', error.message);
      return res.sendStatus(500);
    }
  };
}
