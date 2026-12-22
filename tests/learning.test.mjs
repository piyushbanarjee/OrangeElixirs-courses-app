import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completedProgress, remainingAccess, formatPrice } from '../src/domain/learning.mjs';
import {
  pdfCacheIndexKey,
  chapterCacheKey,
  shouldInvalidateCacheEntry,
  isCachedEntryValid,
} from '../src/domain/pdfCacheLogic.mjs';
import { resolveNotificationTarget, parseAppDeepLink } from '../src/domain/deepLinks.mjs';
import { classifyPurchaseError } from '../src/domain/purchaseErrors.mjs';
test('progress ignores duplicates and removed lessons and never exceeds 100%', () => {
  assert.deepEqual(completedProgress([{ id: 'a' }, { id: 'b' }], ['a', 'a', 'removed']), { completed: 1, total: 2, percent: 50 });
  assert.deepEqual(completedProgress([], ['a']), { completed: 0, total: 0, percent: 0 });
});
test('access ends exactly at expiry and revoked access never becomes active', () => {
  const now = Date.parse('2026-11-01T00:00:00Z');
  assert.equal(remainingAccess({ state: 'active', expiresAt: '2026-11-01T00:00:00Z' }, now).state, 'expired');
  assert.equal(remainingAccess({ state: 'revoked', expiresAt: '2027-01-01' }, now).state, 'revoked');
  assert.equal(remainingAccess({ state: 'active', expiresAt: 'broken' }, now).state, 'unavailable');
  assert.equal(remainingAccess({ state: 'active', expiresAt: '2026-11-01T00:30:00Z' }, now).label, 'Less than 1 hour left');
  assert.equal(remainingAccess({ state: 'active', expiresAt: '2026-11-02T01:00:00Z' }, now).days, 2);
});
test('unknown price is never mistaken for a free course', () => {
  assert.equal(formatPrice(null), 'Price coming soon'); assert.equal(formatPrice(0), 'Free'); assert.match(formatPrice(200000), /2,000/);
});
test('offline PDF cache key invalidates on version change and enforces offline access expiry', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(pdfCacheIndexKey('u1'), 'pdf_cache_index:u1');
  assert.equal(chapterCacheKey('c1', 'm1'), 'c1:m1');
  const entry = { fileUri: 'file:///cache/ch1.pdf', mediaVersion: 'v1', isFree: false, accessExpiresAt: '2026-12-02T00:00:00Z' };
  assert.equal(shouldInvalidateCacheEntry(entry, 'v1'), false);
  assert.equal(shouldInvalidateCacheEntry(entry, 'v2'), true);
  assert.equal(isCachedEntryValid(entry, now), true);
  assert.equal(isCachedEntryValid({ ...entry, accessExpiresAt: '2026-11-30T00:00:00Z' }, now), false);
  assert.equal(isCachedEntryValid({ fileUri: 'file:///cache/free.pdf', isFree: true, accessExpiresAt: null }, now), true);
});
test('notification targets and app deep links route to forum threads and course chapters', () => {
  assert.deepEqual(resolveNotificationTarget({ postId: 'p1', commentId: 'c2' }), {
    name: 'Main',
    params: { screen: 'Forum', params: { postId: 'p1', commentId: 'c2' } },
  });
  assert.deepEqual(resolveNotificationTarget({ courseId: 'c1', moduleId: 'm3' }), {
    name: 'CourseDetails',
    params: { courseId: 'c1', initialModuleId: 'm3' },
  });
  assert.deepEqual(parseAppDeepLink('orangeelixirs://courses/c1/chapters/m3'), {
    name: 'CourseDetails',
    params: { courseId: 'c1', initialModuleId: 'm3' },
  });
  assert.deepEqual(parseAppDeepLink('orangeelixirs://forum/post-9?commentId=c4'), {
    name: 'Main',
    params: { screen: 'Forum', params: { postId: 'post-9', commentId: 'c4' } },
  });
  assert.deepEqual(parseAppDeepLink('orangeelixirs://notifications'), { name: 'Notifications' });
  assert.equal(parseAppDeepLink('javascript:alert(1)'), null);
});
test('Play Billing and UPI purchase error classification handles pending, cancelled, already purchased, and network interruptions', () => {
  assert.equal(classifyPurchaseError({ code: '20' }).kind, 'pending');
  assert.equal(classifyPurchaseError({ userInfo: { readableErrorCode: 'PAYMENT_PENDING_ERROR' } }).kind, 'pending');
  assert.equal(classifyPurchaseError({ code: '1' }).kind, 'cancelled');
  assert.equal(classifyPurchaseError({ userCancelled: true }).kind, 'cancelled');
  assert.equal(classifyPurchaseError({ code: '6' }).kind, 'already_purchased');
  assert.equal(classifyPurchaseError({ code: '15' }).kind, 'in_progress');
  assert.equal(classifyPurchaseError({ code: '10' }).kind, 'network');
  assert.equal(classifyPurchaseError({ code: '35' }).kind, 'network');
  assert.equal(classifyPurchaseError({ message: 'Unexpected billing failure' }).kind, 'error');
});
