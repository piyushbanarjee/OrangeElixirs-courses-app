export const BANNED_WORDS = ['bitch', 'fuck', 'sex', 'pimp', 'whore', 'bdsm', 'porn', 'pornography', 'piss', 'ass', 'shit', 'rape', 'chutiya', 'chod', 'chud', 'gaand', 'bhosdi', 'kutta', 'randi'];

export const isBanned = text =>
  typeof text === 'string' && text.toLowerCase().split(/[^a-z]+/).some(word => BANNED_WORDS.includes(word));

export function validateDisplayName(value) {
  if (typeof value !== 'string') return { valid: false, error: 'Enter your name.' };
  const name = value.trim();
  if (name.length < 2 || name.length > 60) {
    return { valid: false, error: 'Name must be between 2 and 60 characters.' };
  }
  if (isBanned(name)) {
    return { valid: false, error: 'Please choose a respectful display name.' };
  }
  const lower = name.toLowerCase();
  if (lower.includes('orange elixirs') || lower.includes('admin') || lower.includes('moderator')) {
    return { valid: false, error: 'That name is reserved. Please choose another.' };
  }
  return { valid: true, name };
}
