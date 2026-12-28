export const SANDBOX_REVIEW_WINDOW_DAYS = 1;

export function mapRevenueCatStore(value) {
  const raw = String(value || '').trim().toUpperCase();
  if (raw === 'APP_STORE' || raw === 'MAC_APP_STORE') return 'APP_STORE';
  if (raw === 'PLAY_STORE') return 'PLAY_STORE';
  if (raw === 'TEST_STORE') return 'TEST_STORE';
  return null;
}

export function evaluateSandboxAccess({ environment, store, isAllowListedTester }) {
  if (!store) {
    return { allowed: false, limitedReviewWindow: false, maxAccessDays: null };
  }
  if (store === 'TEST_STORE' && environment !== 'SANDBOX') {
    return { allowed: false, limitedReviewWindow: false, maxAccessDays: null };
  }
  if (environment !== 'SANDBOX') {
    return { allowed: true, limitedReviewWindow: false, maxAccessDays: null };
  }
  if (isAllowListedTester) {
    return { allowed: true, limitedReviewWindow: false, maxAccessDays: null };
  }
  if (store === 'APP_STORE') {
    return { allowed: true, limitedReviewWindow: true, maxAccessDays: SANDBOX_REVIEW_WINDOW_DAYS };
  }
  return { allowed: false, limitedReviewWindow: false, maxAccessDays: null };
}
