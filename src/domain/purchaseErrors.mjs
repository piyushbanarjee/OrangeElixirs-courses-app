export function classifyPurchaseError(error) {
  const code = String(error?.code ?? error?.userInfo?.readableErrorCode ?? '').trim();
  if (error?.userCancelled === true || code === '1' || code === 'PURCHASE_CANCELLED_ERROR') {
    return { kind: 'cancelled', message: 'Purchase cancelled.' };
  }
  if (code === '20' || code === 'PAYMENT_PENDING_ERROR') {
    return {
      kind: 'pending',
      message: 'Payment is pending confirmation (common with UPI or bank approvals). Your pass will unlock automatically once confirmed.',
    };
  }
  if (code === '6' || code === 'PRODUCT_ALREADY_PURCHASED_ERROR') {
    return {
      kind: 'already_purchased',
      message: 'This pass is already owned by your store account. Restoring your access…',
    };
  }
  if (code === '15' || code === 'OPERATION_ALREADY_IN_PROGRESS_ERROR') {
    return {
      kind: 'in_progress',
      message: 'A store checkout is already in progress. Finish checking your payment before trying again.',
    };
  }
  if (
    code === '10' ||
    code === '32' ||
    code === '35' ||
    code === 'NETWORK_ERROR' ||
    code === 'OFFLINE_CONNECTION_ERROR' ||
    code === 'PRODUCT_REQUEST_TIMED_OUT_ERROR'
  ) {
    return {
      kind: 'network',
      message: 'Connection interrupted during checkout. Tap Refresh access or Restore purchases — you will not be charged twice.',
    };
  }
  return {
    kind: 'error',
    message: error?.message || 'The store could not complete this request.',
  };
}
