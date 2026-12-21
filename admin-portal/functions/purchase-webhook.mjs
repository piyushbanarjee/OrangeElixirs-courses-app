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

function recomputeEnrollment(completedPurchases, courseId, courseTitle) {
  const active = completedPurchases
    .filter(item => item.courseId === courseId && item.status === 'completed' && Number.isFinite(Date.parse(item.purchasedAt)))
    .sort((a, b) => Date.parse(a.purchasedAt) - Date.parse(b.purchasedAt));
  if (!active.length) return null;
  let expiresMs = 0;
  let latest = null;
  for (const item of active) {
    const start = Math.max(expiresMs, Date.parse(item.purchasedAt));
    expiresMs = start + (item.accessDays || 30) * DAY_MS;
    latest = item;
  }
  return {
    courseId,
    courseTitle: latest.courseTitle || courseTitle,
    purchasedAt: latest.purchasedAt,
    expiresAt: new Date(expiresMs).toISOString(),
    accessDays: latest.accessDays,
    source: latest.source,
    pricePaise: latest.pricePaise ?? null,
    currency: latest.currency || null,
    purchaseId: latest.id,
    status: 'active',
  };
}

export function createPurchaseWebhook({ db, secret, courseId, products, environment = 'PRODUCTION', now = Date.now }) {
  return async (req, res) => {
    if (req.method !== 'POST') return res.sendStatus(405);
    if (!authorized(req.get('authorization'), secret)) return res.sendStatus(401);

    const event = req.body?.event;
    const { type, store, product_id: product, transaction_id: transaction, app_user_id: uid } = event || {};
    if (type === 'TRANSFER') {
      const fromUids = Array.isArray(event.transferred_from) ? event.transferred_from : [];
      const toUids = Array.isArray(event.transferred_to) ? event.transferred_to : [];
      if (!courseId || !toUids.length || !['PRODUCTION', 'SANDBOX'].includes(event.environment)) return res.sendStatus(204);
      const validUid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
      if (!fromUids.every(validUid) || !toUids.every(validUid)) return res.sendStatus(400);
      try {
        await db.runTransaction(async tx => {
          const courseSnapshot = await tx.get(db.doc('courses/' + courseId));
          if (!courseSnapshot.exists) throw new Error('The paid course is not configured.');
          const targetUid = toUids[0];
          const [targetDeletion, targetTester] = await tx.getAll(
            db.doc('account_deletions/' + targetUid),
            db.doc('sandbox_testers/' + targetUid),
          );
          if (event.environment === 'SANDBOX' && !targetTester.exists) return;
          if (targetDeletion.exists && targetDeletion.data().status !== 'pending') return;
          const moved = [];
          for (const sourceUid of fromUids) {
            if (sourceUid === targetUid) continue;
            const sourcePurchases = await tx.get(db.collection('users/' + sourceUid + '/purchases').where('courseId', '==', courseId));
            for (const doc of sourcePurchases.docs) {
              const data = doc.data();
              if (data.status === 'completed') moved.push({ id: doc.id, ref: doc.ref, data });
            }
          }
          if (!moved.length) return;
          const targetExisting = await tx.get(db.collection('users/' + targetUid + '/purchases').where('courseId', '==', courseId));
          const merged = targetExisting.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          for (const item of moved) {
            tx.update(item.ref, { status: 'transferred' });
            tx.set(db.doc('users/' + targetUid + '/purchases/' + item.id), item.data);
            tx.set(db.doc('store_transactions/' + item.id), { uid: targetUid, status: 'completed' }, { merge: true });
            merged.push({ id: item.id, ...item.data });
          }
          for (const sourceUid of fromUids) {
            if (sourceUid === targetUid) continue;
            const remainingSource = await tx.get(db.collection('users/' + sourceUid + '/purchases').where('courseId', '==', courseId));
            const movedIds = new Set(moved.map(m => m.id));
            const recomputedSource = recomputeEnrollment(
              remainingSource.docs.filter(d => !movedIds.has(d.id)).map(d => ({ id: d.id, ...d.data() })),
              courseId, courseSnapshot.data().title,
            );
            const sourceAccess = db.doc('users/' + sourceUid + '/enrollments/' + courseId);
            if (recomputedSource) tx.set(sourceAccess, recomputedSource);
            else tx.set(sourceAccess, { status: 'revoked', courseId }, { merge: true });
          }
          const recomputedTarget = recomputeEnrollment(merged, courseId, courseSnapshot.data().title);
          if (recomputedTarget) tx.set(db.doc('users/' + targetUid + '/enrollments/' + courseId), recomputedTarget);
        });
        return res.sendStatus(204);
      } catch (error) {
        console.error('Course transfer transaction failed', error.message);
        return res.sendStatus(500);
      }
    }

    if (!['NON_RENEWING_PURCHASE', 'CANCELLATION'].includes(type) ||
        !courseId || !products[store] || products[store] !== product ||
        !['PRODUCTION', 'SANDBOX'].includes(event.environment)) return res.sendStatus(204);
    if (event.environment !== environment && event.environment !== 'SANDBOX') return res.sendStatus(204);
    if (typeof transaction !== 'string' || !transaction ||
        typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return res.sendStatus(400);

    const purchaseTime = event.purchased_at_ms;
    if (type === 'NON_RENEWING_PURCHASE' && (!Number.isSafeInteger(purchaseTime) || purchaseTime <= 0 || purchaseTime > now() + 300000)) return res.sendStatus(400);
    const purchaseId = createHash('sha256').update([event.environment, store, transaction].join(':')).digest('hex');
    const receipt = db.doc('store_transactions/' + purchaseId);
    const history = db.doc('users/' + uid + '/purchases/' + purchaseId);
    const access = db.doc('users/' + uid + '/enrollments/' + courseId);
    const course = db.doc('courses/' + courseId);
    const sandboxTester = db.doc('sandbox_testers/' + uid);

    try {
      await db.runTransaction(async tx => {
        const [previous, enrollment, courseSnapshot, deletion, tester] = await tx.getAll(
          receipt, access, course, db.doc('account_deletions/' + uid), sandboxTester,
        );
        if (event.environment === 'SANDBOX' && !tester.exists) return;
        if (deletion.exists && deletion.data().status !== 'pending') return;
        if (!courseSnapshot.exists) throw new Error('The paid course is not configured.');
        if (previous.exists && previous.data().uid !== uid) throw new Error('Transaction account mismatch.');
        if (type === 'CANCELLATION') {
          const allPurchases = await tx.get(db.collection('users/' + uid + '/purchases').where('courseId', '==', courseId));
          tx.set(receipt, { uid, status: 'refunded' }, { merge: true });
          if (previous.data()?.status === 'completed') tx.update(history, { status: 'refunded' });
          const remaining = allPurchases.docs
            .filter(doc => doc.id !== purchaseId)
            .map(doc => ({ id: doc.id, ...doc.data() }));
          const recomputed = recomputeEnrollment(remaining, courseId, courseSnapshot.data().title);
          if (recomputed) tx.set(access, recomputed);
          else if (enrollment.data()?.purchaseId === purchaseId || enrollment.exists) tx.update(access, { status: 'refunded' });
          return;
        }
        if (previous.exists) return;
        const purchasedAt = new Date(purchaseTime).toISOString();
        const accessDays = durationAtPurchase(courseSnapshot.data(), purchaseTime);
        const existing = enrollment.data();
        const start = existing?.status === 'active'
          ? Math.max(Date.parse(existing.expiresAt) || 0, purchaseTime)
          : purchaseTime;
        const expiry = start + accessDays * DAY_MS;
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
        if (existing?.status !== 'active' || (Date.parse(existing.expiresAt) || 0) < expiry) {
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
