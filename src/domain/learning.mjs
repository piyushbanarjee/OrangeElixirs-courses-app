export function completedProgress(modules = [], completed = []) {
  const valid = new Set(modules.map(module => module.id));
  const count = new Set(completed.filter(id => valid.has(id))).size;
  return { completed: count, total: valid.size, percent: valid.size ? Math.round(count / valid.size * 100) : 0 };
}

export function remainingAccess(access, now = Date.now()) {
  if (!access || access.state === 'not_enrolled') return { state: 'not_enrolled', label: 'Not enrolled' };
  if (access.state === 'revoked') return { state: 'revoked', label: 'Access withdrawn' };
  if (access.state !== 'active' && access.state !== 'expired') return { state: 'unavailable', label: 'Access unavailable' };
  const expires = Date.parse(access.expiresAt);
  if (!Number.isFinite(expires)) return { state: 'unavailable', label: 'Access unavailable' };
  const remaining = expires - now;
  if (remaining <= 0 || access.state === 'expired') return { state: 'expired', label: 'Access expired' };
  const days = Math.ceil(remaining / 86400000);
  return { state: 'active', label: remaining < 3600000 ? 'Less than 1 hour left' : `${days} day${days === 1 ? '' : 's'} of access left`, days, expiresAt: expires };
}

export function formatPrice(pricePaise, currency = 'INR') {
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) return 'Price coming soon';
  if (pricePaise === 0) return 'Free';
  const code = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : 'INR';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: code, maximumFractionDigits: 2 }).format(pricePaise / 100);
}
