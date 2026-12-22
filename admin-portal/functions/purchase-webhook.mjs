import { createHash, timingSafeEqual } from 'node:crypto';

const DAY_MS = 86400000;
const VALID_UID = /^[A-Za-z0-9_-]{1,128}$/;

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

function recomputeEnrollment(completedPurchases, courseId, courseTitle, nowMs = 0) {
  const active = completedPurchases
    .filter(item => item.courseId === courseId && item.status === 'completed' && Number.isFinite(Date.parse(item.purchasedAt)))
    .sort((a, b) => Date.parse(a.purchasedAt) - Date.parse(b.purchasedAt));
  if (!active.length) return null;
  let expiresMs = 0;
  let latest = null;
  for (const item of active) {
    const explicitExpiry = Date.parse(item.expiresAt);
    const purchasedMs = Date.parse(item.purchasedAt);
    const start = Math.max(expiresMs, purchasedMs);
    const calculated = start + (item.accessDays || 30) * DAY_MS;
    expiresMs = Number.isFinite(explicitExpiry) && item.explicitExpiry === true
      ? Math.max(expiresMs, explicitExpiry)
      : calculated;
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
    status: expiresMs > nowMs ? 'active' : 'expired',
  };
}

export function createPurchaseWebhook({ db, secret, courseId, products, environment = 'PRODUCTION', now = Date.now }) {
  return async (req, res) => {
    if (req.method !== 'POST') return res.sendStatus(405);
    if (!authorized(req.get('authorization'), secret)) return res.sendStatus(401);

    const event = req.body?.event;
    const { type, store, product_id: product, new_product_id: newProduct, transaction_id: transaction, app_user_id: uid } = event || {};
    if (!courseId || !['PRODUCTION', 'SANDBOX'].includes(event?.environment)) return res.sendStatus(204);
    if (event.environment !== environment && event.environment !== 'SANDBOX') return res.sendStatus(204);
    if (store === 'TEST_STORE' && event.environment !== 'SANDBOX') return res.sendStatus(204);

    if (type === 'TRANSFER') {
      const fromUids = Array.isArray(event.transferred_from) ? event.transferred_from : [];
      const toUids = Array.isArray(event.transferred_to) ? event.transferred_to : [];
      if (!toUids.length) return res.sendStatus(204);
      if (!fromUids.every(v => typeof v === 'string' && VALID_UID.test(v)) || !toUids.every(v => typeof v === 'string' && VALID_UID.test(v))) {
        return res.sendStatus(400);
      }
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
          const sourceSnapshots = new Map();
          for (const sourceUid of fromUids) {
            if (sourceUid === targetUid || sourceSnapshots.has(sourceUid)) continue;
            const sourcePurchases = await tx.get(db.collection('users/' + sourceUid + '/purchases').where('courseId', '==', courseId));
            sourceSnapshots.set(sourceUid, sourcePurchases);
            for (const doc of sourcePurchases.docs) {
              const data = doc.data();
              if (data.status === 'completed') moved.push({ id: doc.id, ref: doc.ref, data });
            }
          }
          if (!moved.length) return;
          const targetExisting = await tx.get(db.collection('users/' + targetUid + '/purchases').where('courseId', '==', courseId));
          const merged = targetExisting.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          const movedIds = new Set(moved.map(m => m.id));
          for (const item of moved) {
            tx.update(item.ref, { status: 'transferred' });
            tx.set(db.doc('users/' + targetUid + '/purchases/' + item.id), item.data);
            tx.set(db.doc('store_transactions/' + item.id), {
              uid: targetUid,
              courseId,
              status: 'completed',
              type: 'TRANSFER',
              environment: event.environment,
              updatedAt: new Date(now()).toISOString(),
            }, { merge: true });
            merged.push({ id: item.id, ...item.data });
          }
          for (const [sourceUid, remainingSource] of sourceSnapshots.entries()) {
            const recomputedSource = recomputeEnrollment(
              remainingSource.docs.filter(d => !movedIds.has(d.id)).map(d => ({ id: d.id, ...d.data() })),
              courseId, courseSnapshot.data().title, now(),
            );
            const sourceAccess = db.doc('users/' + sourceUid + '/enrollments/' + courseId);
            if (recomputedSource) tx.set(sourceAccess, recomputedSource);
            else tx.set(sourceAccess, { status: 'revoked', courseId }, { merge: true });
          }
          const recomputedTarget = recomputeEnrollment(merged, courseId, courseSnapshot.data().title, now());
          if (recomputedTarget) tx.set(db.doc('users/' + targetUid + '/enrollments/' + courseId), recomputedTarget);
        });
        return res.sendStatus(204);
      } catch (error) {
        console.error('Course transfer transaction failed', error.message);
        return res.sendStatus(500);
      }
    }

    const supported = ['INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'CANCELLATION', 'EXPIRATION', 'BILLING_ISSUE', 'PRODUCT_CHANGE'];
    const targetProduct = type === 'PRODUCT_CHANGE' ? (newProduct || product) : product;
    if (!supported.includes(type) || !products[store] || products[store] !== targetProduct) return res.sendStatus(204);
    if (typeof transaction !== 'string' || !transaction || typeof uid !== 'string' || !VALID_UID.test(uid)) return res.sendStatus(400);

    const purchaseTime = event.purchased_at_ms || event.event_timestamp_ms || now();
    const isGrantEvent = ['INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE'].includes(type);
    if (isGrantEvent && (!Number.isSafeInteger(purchaseTime) || purchaseTime <= 0 || purchaseTime > now() + 300000)) return res.sendStatus(400);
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

        if (type === 'BILLING_ISSUE') {
          if (enrollment.exists) {
            const graceMs = Number.isSafeInteger(event.grace_period_expiration_at_ms) ? event.grace_period_expiration_at_ms : null;
            tx.set(access, {
              billingIssue: true,
              ...(graceMs ? { gracePeriodExpiresAt: new Date(graceMs).toISOString() } : {}),
            }, { merge: true });
          }
          return;
        }

        if (type === 'EXPIRATION') {
          const allPurchases = await tx.get(db.collection('users/' + uid + '/purchases').where('courseId', '==', courseId));
          const updatedRemaining = allPurchases.docs.map(doc => {
            const data = doc.data();
            if (doc.id === purchaseId) return { id: doc.id, ...data, status: 'expired' };
            return { id: doc.id, ...data };
          });
          if (previous.exists) {
            tx.set(receipt, {
              uid,
              courseId,
              source: store,
              type,
              environment: event.environment,
              status: 'expired',
              updatedAt: new Date(now()).toISOString(),
            }, { merge: true });
          }
          if (previous.data()?.status === 'completed') tx.set(history, { status: 'expired' }, { merge: true });
          const recomputed = recomputeEnrollment(updatedRemaining, courseId, courseSnapshot.data().title, now());
          if (recomputed && recomputed.status === 'active') tx.set(access, recomputed);
          else if (enrollment.exists) tx.set(access, { status: 'expired' }, { merge: true });
          return;
        }

        if (type === 'CANCELLATION') {
          const isAutoRenewTurnOff = Number.isSafeInteger(event.expiration_at_ms) && event.expiration_at_ms > now() && event.cancel_reason !== 'CUSTOMER_SUPPORT';
          if (isAutoRenewTurnOff) {
            if (enrollment.exists) tx.set(access, { autoRenew: false }, { merge: true });
            return;
          }
          const allPurchases = await tx.get(db.collection('users/' + uid + '/purchases').where('courseId', '==', courseId));
          const wasCompleted = previous.data()?.status === 'completed';
          tx.set(receipt, {
            uid,
            courseId,
            source: store,
            type,
            environment: event.environment,
            status: 'refunded',
            updatedAt: new Date(now()).toISOString(),
          }, { merge: true });
          if (wasCompleted) tx.update(history, { status: 'refunded' });
          const remaining = allPurchases.docs
            .filter(doc => doc.id !== purchaseId)
            .map(doc => ({ id: doc.id, ...doc.data() }));
          const recomputed = recomputeEnrollment(remaining, courseId, courseSnapshot.data().title, now());
          if (recomputed) tx.set(access, recomputed);
          else if (enrollment.data()?.purchaseId === purchaseId || enrollment.exists) tx.update(access, { status: 'refunded' });
          return;
        }

        if (type === 'PRODUCT_CHANGE') {
          const accessDays = durationAtPurchase(courseSnapshot.data(), purchaseTime);
          const expiry = Number.isSafeInteger(event.expiration_at_ms) && event.expiration_at_ms > purchaseTime
            ? event.expiration_at_ms
            : purchaseTime + accessDays * DAY_MS;
          const expiresAt = new Date(expiry).toISOString();
          const record = {
            courseId, courseTitle: courseSnapshot.data().title, purchasedAt: new Date(purchaseTime).toISOString(), expiresAt,
            accessDays, source: store, status: 'completed', explicitExpiry: Number.isSafeInteger(event.expiration_at_ms),
            pricePaise: event.currency === 'INR' && Number.isFinite(event.price_in_purchased_currency)
              ? Math.round(event.price_in_purchased_currency * 100) : null,
            currency: event.currency || null,
          };
          tx.set(receipt, {
            uid,
            courseId,
            source: store,
            type,
            environment: event.environment,
            pricePaise: record.pricePaise,
            currency: record.currency,
            status: 'completed',
            updatedAt: new Date(now()).toISOString(),
          }, { merge: true });
          tx.set(history, record, { merge: true });
          tx.set(access, { ...record, purchaseId, status: expiry > now() ? 'active' : 'expired', billingIssue: false }, { merge: true });
          return;
        }

        if (previous.exists && type === 'NON_RENEWING_PURCHASE') return;
        const purchasedAt = new Date(purchaseTime).toISOString();
        const accessDays = durationAtPurchase(courseSnapshot.data(), purchaseTime);
        const existing = enrollment.data();
        const hasExplicitExpiry = Number.isSafeInteger(event.expiration_at_ms) && event.expiration_at_ms > purchaseTime;
        const start = existing?.status === 'active'
          ? Math.max(Date.parse(existing.expiresAt) || 0, purchaseTime)
          : purchaseTime;
        const expiry = hasExplicitExpiry ? event.expiration_at_ms : start + accessDays * DAY_MS;
        const expiresAt = new Date(expiry).toISOString();
        const record = {
          courseId, courseTitle: courseSnapshot.data().title, purchasedAt, expiresAt,
          accessDays, source: store, status: 'completed', explicitExpiry: hasExplicitExpiry,
          pricePaise: event.currency === 'INR' && Number.isFinite(event.price_in_purchased_currency)
            ? Math.round(event.price_in_purchased_currency * 100) : null,
          currency: event.currency || null,
        };
        const txSummary = {
          uid,
          courseId,
          source: store,
          type,
          environment: event.environment,
          pricePaise: record.pricePaise,
          currency: record.currency,
          status: 'completed',
          updatedAt: new Date(now()).toISOString(),
        };
        if (!previous.exists) {
          tx.create(receipt, { ...txSummary, createdAt: txSummary.updatedAt });
          tx.create(history, record);
        } else {
          tx.set(receipt, txSummary, { merge: true });
          tx.set(history, record, { merge: true });
        }
        if (existing?.status !== 'active' || (Date.parse(existing.expiresAt) || 0) < expiry) {
          tx.set(access, { ...record, purchaseId, status: 'active', billingIssue: false, autoRenew: true });
        }
      });
      return res.sendStatus(204);
    } catch (error) {
      console.error('Course purchase transaction failed', error.message);
      return res.sendStatus(500);
    }
  };
}
