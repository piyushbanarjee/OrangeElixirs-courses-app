export const BANNED_WORDS = [
  'bitch', 'fuck', 'sex', 'pimp', 'whore', 'bdsm', 'porn', 'pornography', 'piss',
  'ass', 'shit', 'rape', 'chutiya', 'chod', 'chud', 'gaand', 'bhosdi', 'kutta', 'randi',
];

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

export const isBanned = text =>
  typeof text === 'string' && text.toLowerCase().split(/[^a-z]+/).some(word => BANNED_WORDS.includes(word));

export function validateDisplayName(value) {
  if (typeof value !== 'string') return { valid: false, error: 'Enter your display name.' };
  const name = value.trim();
  if (name.length < 2 || name.length > 60) {
    return { valid: false, error: 'Display name must contain 2–60 characters.' };
  }
  if (/[#@]/.test(name)) {
    return { valid: false, error: 'Display name cannot contain # or @.' };
  }
  if (isBanned(name)) {
    return { valid: false, error: 'Please choose a respectful display name.' };
  }
  if (isReservedDisplayName(name)) {
    return { valid: false, error: 'This display name is reserved.' };
  }
  return { valid: true, name };
}
