import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSandboxAccess, mapRevenueCatStore, SANDBOX_REVIEW_WINDOW_DAYS } from '../purchase-policy.mjs';

test('mapRevenueCatStore maps known stores and rejects unknown or empty values', () => {
  assert.equal(mapRevenueCatStore('app_store'), 'APP_STORE');
  assert.equal(mapRevenueCatStore('APP_STORE'), 'APP_STORE');
  assert.equal(mapRevenueCatStore('mac_app_store'), 'APP_STORE');
  assert.equal(mapRevenueCatStore('play_store'), 'PLAY_STORE');
  assert.equal(mapRevenueCatStore('TEST_STORE'), 'TEST_STORE');
  assert.equal(mapRevenueCatStore(''), null);
  assert.equal(mapRevenueCatStore(null), null);
  assert.equal(mapRevenueCatStore(undefined), null);
  assert.equal(mapRevenueCatStore('AMAZON'), null);
  assert.equal(mapRevenueCatStore('STRIPE'), null);
});

test('evaluateSandboxAccess enforces unified B3 policy for sync and webhook', () => {
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'PRODUCTION', store: 'APP_STORE', isAllowListedTester: false }),
    { allowed: true, limitedReviewWindow: false, maxAccessDays: null },
  );
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'PRODUCTION', store: 'TEST_STORE', isAllowListedTester: true }),
    { allowed: false, limitedReviewWindow: false, maxAccessDays: null },
  );
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'SANDBOX', store: 'PLAY_STORE', isAllowListedTester: true }),
    { allowed: true, limitedReviewWindow: false, maxAccessDays: null },
  );
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'SANDBOX', store: 'APP_STORE', isAllowListedTester: true }),
    { allowed: true, limitedReviewWindow: false, maxAccessDays: null },
  );
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'SANDBOX', store: 'APP_STORE', isAllowListedTester: false }),
    { allowed: true, limitedReviewWindow: true, maxAccessDays: SANDBOX_REVIEW_WINDOW_DAYS },
  );
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'SANDBOX', store: 'PLAY_STORE', isAllowListedTester: false }),
    { allowed: false, limitedReviewWindow: false, maxAccessDays: null },
  );
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'SANDBOX', store: 'TEST_STORE', isAllowListedTester: false }),
    { allowed: false, limitedReviewWindow: false, maxAccessDays: null },
  );
  assert.deepEqual(
    evaluateSandboxAccess({ environment: 'SANDBOX', store: null, isAllowListedTester: true }),
    { allowed: false, limitedReviewWindow: false, maxAccessDays: null },
  );
});
