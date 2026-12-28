import { createHash, timingSafeEqual } from 'node:crypto';
import { evaluateSandboxAccess, mapRevenueCatStore } from './purchase-policy.mjs';

const DAY_MS = 86400000;
const VALID_UID = /^[A-Za-z0-9_-]{1,128}$/;
const isAnonymousRcId = value => typeof value === 'string' && value.startsWith('$RCAnonymousID:');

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
    ...(latest.environment ? { environment: latest.environment } : {}),
  };
}

export function createPurchaseWebhook({ db, auth = null, secret, courseId, products, environment = 'PRODUCTION', now = Date.now }) {
  const resolveSecret = () => (typeof secret === 'function' ? secret() : secret);
  const resolveProducts = () => (typeof products === 'function' ? products() : products);

  return async (req, res) => {
    if (req.method !== 'POST') return res.sendStatus(405);
    if (!authorized(req.get('authorization'), resolveSecret())) return res.sendStatus(401);

    const event = req.body?.event;
    const { type, store, product_id: product, new_product_id: newProduct, transaction_id: transaction, app_user_id: uid } = event || {};
    if (!courseId || !['PRODUCTION', 'SANDBOX'].includes(event?.environment)) return res.sendStatus(204);
    if (event.environment !== environment && event.environment !== 'SANDBOX') return res.sendStatus(204);
    if (store === 'TEST_STORE' && event.environment !== 'SANDBOX') return res.sendStatus(204);

    const eventMarkerRef = typeof event.id === 'string' && VALID_UID.test(event.id)
      ? db.doc('processed_events/rc_' + event.id)
      : null;

    if (type === 'TRANSFER') {
      const rawFrom = Array.isArray(event.transferred_from) ? event.transferred_from : [];
      const rawTo = Array.isArray(event.transferred_to) ? event.transferred_to : [];
      if (!rawTo.length) return res.sendStatus(204);

      for (const entry of [...rawFrom, ...rawTo]) {
        if (typeof entry !== 'string' || (!VALID_UID.test(entry) && !isAnonymousRcId(entry))) {
          return res.sendStatus(400);
        }
      }
      const fromUids = rawFrom.filter(v => !isAnonymousRcId(v));
      const toUids = rawTo.filter(v => !isAnonymousRcId(v));
      if (!fromUids.length || !toUids.length) return res.sendStatus(204);

      try {
        await db.runTransaction(async tx => {
          const targetUid = toUids[0];
          const reads = [
            tx.get(db.doc('courses/' + courseId)),
            tx.get(db.doc('account_deletions/' + targetUid)),
            tx.get(db.doc('sandbox_testers/' + targetUid)),
            ...(eventMarkerRef ? [tx.get(eventMarkerRef)] : []),
          ];
          const [courseSnapshot, targetDeletion, targetTester, eventMarker] = await Promise.all(reads);
          if (eventMarker?.exists) return;
          if (!courseSnapshot.exists) throw new Error('The paid course is not configured.');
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
          if (eventMarkerRef) tx.create(eventMarkerRef, { processedAt: new Date(now()).toISOString(), type });
        });
        return res.sendStatus(204);
      } catch (error) {
        console.error('Course transfer transaction failed', error.message);
        return res.sendStatus(500);
      }
    }

    const activeProducts = resolveProducts();
    const mappedStore = mapRevenueCatStore(store);
    const supported = ['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'CANCELLATION', 'EXPIRATION', 'BILLING_ISSUE', 'PRODUCT_CHANGE'];
    const targetProduct = type === 'PRODUCT_CHANGE' ? (newProduct || product) : product;
    if (!supported.includes(type) || !mappedStore || !activeProducts[mappedStore] || activeProducts[mappedStore] !== targetProduct) return res.sendStatus(204);
    if (typeof transaction !== 'string' || !transaction || typeof uid !== 'string' || !VALID_UID.test(uid)) return res.sendStatus(400);

    const purchaseTime = event.purchased_at_ms || event.event_timestamp_ms || now();
    const eventTimestampMs = Number.isSafeInteger(event.event_timestamp_ms) && event.event_timestamp_ms > 0
      ? event.event_timestamp_ms
      : null;
    const isGrantEvent = ['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE'].includes(type);
    if (isGrantEvent && (!Number.isSafeInteger(purchaseTime) || purchaseTime <= 0 || purchaseTime > now() + 300000)) return res.sendStatus(400);
    const purchaseId = createHash('sha256').update([event.environment, mappedStore, transaction].join(':')).digest('hex');
    const receipt = db.doc('store_transactions/' + purchaseId);
    const history = db.doc('users/' + uid + '/purchases/' + purchaseId);
    const access = db.doc('users/' + uid + '/enrollments/' + courseId);
    const course = db.doc('courses/' + courseId);
    const sandboxTester = db.doc('sandbox_testers/' + uid);

    try {
      if (isGrantEvent && typeof auth?.getUser === 'function') {
        let userExists = true;
        try {
          await auth.getUser(uid);
        } catch (error) {
          if (error?.code === 'auth/user-not-found') {
            userExists = false;
          } else {
            throw error;
          }
        }
        if (!userExists) {
          await db.runTransaction(async tx => {
            if (eventMarkerRef) {
              const marker = await tx.get(eventMarkerRef);
              if (marker.exists) return;
            }
            const timestampIso = new Date(now()).toISOString();
            tx.set(db.doc('orphaned_purchases/' + purchaseId), {
              uid,
              courseId,
              source: mappedStore,
              productId: targetProduct,
              transactionId: transaction,
              type,
              environment: event.environment,
              eventTimestampMs,
              purchasedAtMs: purchaseTime,
              expirationAtMs: Number.isSafeInteger(event.expiration_at_ms) ? event.expiration_at_ms : null,
              pricePaise: event.environment === 'SANDBOX' ? null : (event.currency === 'INR' && Number.isFinite(event.price_in_purchased_currency)
                ? Math.round(event.price_in_purchased_currency * 100) : null),
              currency: event.currency || null,
              reason: 'auth_user_not_found',
              createdAt: timestampIso,
              updatedAt: timestampIso,
            }, { merge: true });
            if (eventMarkerRef) {
              tx.create(eventMarkerRef, {
                processedAt: timestampIso,
                type,
                transactionId: transaction,
                orphaned: true,
              });
            }
          });
          return res.sendStatus(204);
        }
      }

      await db.runTransaction(async tx => {
        const refs = [receipt, access, course, db.doc('account_deletions/' + uid), sandboxTester];
        if (eventMarkerRef) refs.push(eventMarkerRef);
        const snaps = await tx.getAll(...refs);
        const [previous, enrollment, courseSnapshot, deletion, tester] = snaps;
        const eventMarker = eventMarkerRef ? snaps[5] : null;

        if (eventMarker?.exists) return;
        const sandboxPolicy = evaluateSandboxAccess({
          environment: event.environment,
          store: mappedStore,
          isAllowListedTester: tester.exists,
        });
        if (!sandboxPolicy.allowed) return;
        const unlistedAppStoreSandbox = sandboxPolicy.limitedReviewWindow;
        if (deletion.exists && deletion.data().status !== 'pending') return;
        if (!courseSnapshot.exists) throw new Error('The paid course is not configured.');
        if (previous.exists && previous.data().uid !== uid) throw new Error('Transaction account mismatch.');

        const recordProcessed = () => {
          if (eventMarkerRef) {
            tx.create(eventMarkerRef, {
              processedAt: new Date(now()).toISOString(),
              type,
              transactionId: transaction,
              ...(eventTimestampMs !== null ? { eventTimestampMs } : {}),
            });
          }
        };

        const prevTxEventMs = Number.isSafeInteger(previous.data()?.lastEventTimestampMs)
          ? previous.data().lastEventTimestampMs
          : 0;
        const prevEnrollmentEventMs =
          enrollment.data()?.purchaseId === purchaseId && Number.isSafeInteger(enrollment.data()?.lastEventTimestampMs)
            ? enrollment.data().lastEventTimestampMs
            : 0;
        const lastProcessedEventMs = Math.max(prevTxEventMs, prevEnrollmentEventMs);
        if (eventTimestampMs !== null && lastProcessedEventMs > 0 && eventTimestampMs < lastProcessedEventMs) {
          recordProcessed();
          return;
        }
        const nextEventTimestampMs = eventTimestampMs !== null
          ? Math.max(lastProcessedEventMs, eventTimestampMs)
          : (lastProcessedEventMs > 0 ? lastProcessedEventMs : null);
        const timestampField = nextEventTimestampMs !== null ? { lastEventTimestampMs: nextEventTimestampMs } : {};

        if (type === 'BILLING_ISSUE') {
          if (enrollment.exists) {
            const existingExpiresMs = Date.parse(enrollment.data()?.expiresAt) || 0;
            const graceMs = Number.isSafeInteger(event.grace_period_expiration_at_ms)
              ? event.grace_period_expiration_at_ms
              : (Number.isSafeInteger(event.expiration_at_ms) ? event.expiration_at_ms : null);
            const extendedExpiresMs = graceMs && graceMs > existingExpiresMs ? graceMs : null;
            tx.set(access, {
              status: 'active',
              billingIssue: true,
              ...(graceMs ? { gracePeriodExpiresAt: new Date(graceMs).toISOString() } : {}),
              ...(extendedExpiresMs ? { expiresAt: new Date(extendedExpiresMs).toISOString() } : {}),
              ...timestampField,
            }, { merge: true });
          }
          if (previous.exists && eventTimestampMs !== null) {
            tx.set(receipt, { ...timestampField, updatedAt: new Date(now()).toISOString() }, { merge: true });
          }
          recordProcessed();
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
              source: mappedStore,
              type,
              environment: event.environment,
              status: 'expired',
              ...timestampField,
              updatedAt: new Date(now()).toISOString(),
            }, { merge: true });
          }
          if (previous.data()?.status === 'completed') tx.set(history, { status: 'expired' }, { merge: true });
          const recomputed = recomputeEnrollment(updatedRemaining, courseId, courseSnapshot.data().title, now());
          if (recomputed && recomputed.status === 'active') tx.set(access, recomputed);
          else if (enrollment.exists) tx.set(access, { status: 'expired', autoRenewing: false, autoRenew: false, billingIssue: false, ...timestampField }, { merge: true });
          recordProcessed();
          return;
        }

        if (type === 'CANCELLATION') {
          const isAutoRenewTurnOff = Number.isSafeInteger(event.expiration_at_ms) && event.expiration_at_ms > now() && event.cancel_reason !== 'CUSTOMER_SUPPORT';
          if (isAutoRenewTurnOff) {
            const existingExpiresMs = Date.parse(enrollment.data()?.expiresAt) || 0;
            const targetExpiresAt = new Date(Math.max(existingExpiresMs, event.expiration_at_ms)).toISOString();
            tx.set(access, {
              courseId,
              status: 'active',
              expiresAt: targetExpiresAt,
              autoRenewing: false,
              autoRenew: false,
              source: mappedStore,
              environment: event.environment,
              ...timestampField,
            }, { merge: true });
            if (previous.exists && eventTimestampMs !== null) {
              tx.set(receipt, { ...timestampField, updatedAt: new Date(now()).toISOString() }, { merge: true });
            }
            recordProcessed();
            return;
          }
          const allPurchases = await tx.get(db.collection('users/' + uid + '/purchases').where('courseId', '==', courseId));
          const wasCompleted = previous.data()?.status === 'completed';
          tx.set(receipt, {
            uid,
            courseId,
            source: mappedStore,
            type,
            environment: event.environment,
            status: 'refunded',
            ...timestampField,
            updatedAt: new Date(now()).toISOString(),
          }, { merge: true });
          if (wasCompleted) tx.update(history, { status: 'refunded' });
          const remaining = allPurchases.docs
            .filter(doc => doc.id !== purchaseId)
            .map(doc => ({ id: doc.id, ...doc.data() }));
          const recomputed = recomputeEnrollment(remaining, courseId, courseSnapshot.data().title, now());
          if (recomputed) tx.set(access, recomputed);
          else if (enrollment.data()?.purchaseId === purchaseId || enrollment.exists) tx.update(access, { status: 'refunded', ...timestampField });
          recordProcessed();
          return;
        }

        // Never resurrect a refunded receipt on redelivered purchase events.
        if (previous.exists && previous.data()?.status === 'refunded') {
          recordProcessed();
          return;
        }

        if (type === 'PRODUCT_CHANGE') {
          const accessDays = unlistedAppStoreSandbox ? sandboxPolicy.maxAccessDays : durationAtPurchase(courseSnapshot.data(), purchaseTime);
          const expiry = unlistedAppStoreSandbox
            ? purchaseTime + DAY_MS
            : (Number.isSafeInteger(event.expiration_at_ms) && event.expiration_at_ms > purchaseTime
              ? event.expiration_at_ms
              : purchaseTime + accessDays * DAY_MS);
          const expiresAt = new Date(expiry).toISOString();
          const record = {
            courseId, courseTitle: courseSnapshot.data().title, purchasedAt: new Date(purchaseTime).toISOString(), expiresAt,
            accessDays, source: mappedStore, status: 'completed', environment: event.environment,
            explicitExpiry: unlistedAppStoreSandbox || Number.isSafeInteger(event.expiration_at_ms),
            pricePaise: event.environment === 'SANDBOX' ? null : (event.currency === 'INR' && Number.isFinite(event.price_in_purchased_currency)
              ? Math.round(event.price_in_purchased_currency * 100) : null),
            currency: event.currency || null,
          };
          tx.set(receipt, {
            uid,
            courseId,
            source: mappedStore,
            type,
            environment: event.environment,
            pricePaise: record.pricePaise,
            currency: record.currency,
            status: 'completed',
            ...timestampField,
            updatedAt: new Date(now()).toISOString(),
          }, { merge: true });
          tx.set(history, record, { merge: true });
          tx.set(access, { ...record, purchaseId, status: expiry > now() ? 'active' : 'expired', billingIssue: false, autoRenewing: true, autoRenew: true, ...timestampField }, { merge: true });
          recordProcessed();
          return;
        }

        if (previous.exists && (type === 'NON_RENEWING_PURCHASE' || type === 'INITIAL_PURCHASE') && !Number.isSafeInteger(event.expiration_at_ms)) {
          recordProcessed();
          return;
        }
        const purchasedAt = new Date(purchaseTime).toISOString();
        const accessDays = unlistedAppStoreSandbox ? sandboxPolicy.maxAccessDays : durationAtPurchase(courseSnapshot.data(), purchaseTime);
        const existing = enrollment.data();
        const hasExplicitExpiry = Number.isSafeInteger(event.expiration_at_ms) && event.expiration_at_ms > purchaseTime;
        const start = existing?.status === 'active'
          ? Math.max(Date.parse(existing.expiresAt) || 0, purchaseTime)
          : purchaseTime;
        const expiry = unlistedAppStoreSandbox
          ? (hasExplicitExpiry ? Math.min(event.expiration_at_ms, purchaseTime + DAY_MS) : purchaseTime + DAY_MS)
          : (hasExplicitExpiry ? event.expiration_at_ms : start + accessDays * DAY_MS);
        const expiresAt = new Date(expiry).toISOString();
        const record = {
          courseId, courseTitle: courseSnapshot.data().title, purchasedAt, expiresAt,
          accessDays, source: mappedStore, status: 'completed', environment: event.environment,
          explicitExpiry: unlistedAppStoreSandbox || hasExplicitExpiry,
          autoRenewing: type !== 'NON_RENEWING_PURCHASE',
          pricePaise: event.environment === 'SANDBOX' ? null : (event.currency === 'INR' && Number.isFinite(event.price_in_purchased_currency)
            ? Math.round(event.price_in_purchased_currency * 100) : null),
          currency: event.currency || null,
        };
        const txSummary = {
          uid,
          courseId,
          source: mappedStore,
          type,
          environment: event.environment,
          pricePaise: record.pricePaise,
          currency: record.currency,
          status: 'completed',
          ...timestampField,
          updatedAt: new Date(now()).toISOString(),
        };
        if (!previous.exists) {
          tx.create(receipt, { ...txSummary, createdAt: txSummary.updatedAt });
          tx.create(history, record);
        } else {
          tx.set(receipt, txSummary, { merge: true });
          tx.set(history, record, { merge: true });
        }
        const autoRenewing = type !== 'NON_RENEWING_PURCHASE';
        const existingExpiryMs = Date.parse(existing?.expiresAt) || 0;
        const shouldUpdateAccess =
          existing?.status !== 'active' ||
          existingExpiryMs < expiry ||
          type === 'UNCANCELLATION' ||
          type === 'RENEWAL';
        if (shouldUpdateAccess) {
          const nextExpiry = type === 'UNCANCELLATION' ? Math.max(existingExpiryMs, expiry) : expiry;
          tx.set(access, {
            ...record,
            expiresAt: new Date(nextExpiry).toISOString(),
            purchaseId,
            status: nextExpiry > now() ? 'active' : 'expired',
            billingIssue: false,
            autoRenewing,
            autoRenew: autoRenewing,
            ...timestampField,
          });
        }
        recordProcessed();
      });
      return res.sendStatus(204);
    } catch (error) {
      console.error('Course purchase transaction failed', error.message);
      return res.sendStatus(500);
    }
  };
}
