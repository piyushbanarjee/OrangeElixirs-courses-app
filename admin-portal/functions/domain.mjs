export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function requireValue(condition, message, status = 400) {
  if (!condition) throw new AppError(status, message);
}
export function text(value, label, max = 5000, required = true) {
  requireValue(typeof value === 'string', `${label} must be text.`);
  const result = value.trim();
  requireValue((!required || result.length > 0) && result.length <= max, `${label} must contain ${required ? '1' : '0'}–${max} characters.`);
  return result;
}
export function id(value) {
  requireValue(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value), 'Invalid record identifier.');
  return value;
}
export function url(value, label) {
  if (!value) return '';
  requireValue(typeof value === 'string' && value.length <= 2048, `${label} is invalid.`);
  let parsed;
  try { parsed = new URL(value); } catch { throw new AppError(400, `${label} must be an HTTPS address.`); }
  requireValue(parsed.protocol === 'https:' && !parsed.username && !parsed.password, `${label} must be an HTTPS address.`);
  return parsed.href;
}
export function courseInput(input) {
  const title = text(input.title, 'Course title', 160);
  const description = text(input.description, 'Description', 6000);
  const category = text(input.category || 'FOUNDATION', 'Category', 80);
  requireValue(Number.isSafeInteger(input.pricePaise) && input.pricePaise >= 0 && input.pricePaise <= 100000000, 'Enter a valid price in paise.');
  requireValue(Number.isInteger(input.accessDays) && input.accessDays >= 1 && input.accessDays <= 3650, 'Access must be between 1 and 3,650 days.');
  requireValue(['draft', 'published', 'archived'].includes(input.status), 'Choose draft, published, or archived.');
  const playProductId = text(input.playProductId || '', 'Google Play product ID', 150, false);
  requireValue(!playProductId || /^[a-z0-9][a-z0-9._]*$/.test(playProductId), 'Google Play product ID must use lowercase letters, numbers, dots, or underscores.');
  requireValue(Array.isArray(input.modules) && input.modules.length <= 200, 'A course can have up to 200 lessons.');
  const seen = new Set();
  const parsedModules = input.modules.map((module, index) => {
    const moduleId = id(module.id);
    requireValue(!seen.has(moduleId), 'Lesson identifiers must be unique.'); seen.add(moduleId);
    const hasOrder = Number.isInteger(module.order) && module.order >= 0;
    requireValue(module.order === undefined || hasOrder, 'Chapter order must be a non-negative integer.');
    requireValue(module.isFree === undefined || typeof module.isFree === 'boolean', 'Chapter free status must be true or false.');
    return {
      id: moduleId,
      title: text(module.title, 'Lesson title', 160),
      duration: text(module.duration || '', 'Lesson duration', 40, false),
      videoUrl: url(module.videoUrl, 'Video URL'),
      pdfUrl: url(module.pdfUrl, 'PDF URL'),
      isFree: Boolean(module.isFree),
      order: hasOrder ? module.order : index,
      _index: index,
    };
  });
  const modules = parsedModules
    .sort((a, b) => a.order - b.order || a._index - b._index)
    .map(({ _index, ...chapter }, index) => ({ ...chapter, order: index }));
  if (input.status === 'published') {
    requireValue(modules.length > 0 && modules.every(m => m.videoUrl || m.pdfUrl), 'Add video or PDF content to every lesson before publishing.');
    requireValue(input.pricePaise === 0 || playProductId, 'Add the Google Play product ID before publishing a paid course.');
  }
  return { title, description, category, pricePaise: input.pricePaise, currency: 'INR', accessDays: input.accessDays, playProductId, status: input.status, modules,
    duration: `${modules.length} lesson${modules.length === 1 ? '' : 's'}` };
}
export function moderatorAction(input, now = Date.now()) {
  const reason = text(input.reason, 'Reason', 1500);
  requireValue(['warn', 'suspend', 'restore'].includes(input.action), 'Unknown moderation action.');
  if (input.action === 'suspend') {
    requireValue(input.days === null || (Number.isInteger(input.days) && input.days >= 1 && input.days <= 365), 'Suspension must last 1–365 days, or be indefinite.');
  }
  const blockedUntil = input.action === 'suspend' && input.days !== null ? now + input.days * 86400000 : null;
  return { reason, blockedUntil, isBlockedIndefinitely: input.action === 'suspend' && input.days === null };
}
export function assertRole(staff, ownerOnly = false) {
  requireValue(staff && ['owner', 'admin'].includes(staff.role) && staff.active !== false, 'This account has no portal access.', 403);
  requireValue(!ownerOnly || staff.role === 'owner', 'Only the owner can perform this action.', 403);
}

export const BANNED_WORDS = ['bitch', 'fuck', 'sex', 'pimp', 'whore', 'bdsm', 'porn', 'pornography', 'piss', 'ass', 'shit', 'rape', 'chutiya', 'chod', 'chud', 'gaand', 'bhosdi', 'kutta', 'randi'];

const norm = s =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u200b-\u200d\ufeff\u0300-\u036f]/g, '')
    .replace(/0/g, 'o')
    .replace(/[1!]/g, 'i')
    .replace(/\$/g, 's')
    .replace(/@/g, 'a');

export function isReservedDisplayName(name) {
  if (typeof name !== 'string') return false;
  const normalized = norm(name);
  const squashed = normalized.replace(/[^a-z]/g, '');
  return (
    /orangeel[ie]x[ie]rs/.test(squashed) ||
    squashed.includes('moderator') ||
    /(^|[^a-z])admin(istrator)?([^a-z]|$)/.test(normalized)
  );
}

export function isBannedText(value) {
  return typeof value === 'string' && value.toLowerCase().split(/[^a-z]+/).some(word => BANNED_WORDS.includes(word));
}

export function validateDisplayName(value) {
  const name = text(value, 'Display name', 60);
  requireValue(name.length >= 2, 'Display name must contain 2–60 characters.');
  requireValue(!/[#@]/.test(name), 'Display name cannot contain # or @.');
  requireValue(!isBannedText(name), 'Please choose a respectful display name.');
  requireValue(!isReservedDisplayName(name), 'This display name is reserved.');
  return name;
}

export function userTagForUid(uid) {
  if (typeof uid !== 'string' || !uid) return '0000';
  let hash = 2166136261;
  for (let i = 0; i < uid.length; i += 1) {
    hash ^= uid.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(36).padStart(4, '0').slice(-4).toLowerCase();
}
