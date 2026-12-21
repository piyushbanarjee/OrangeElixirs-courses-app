export const BANNED_WORDS = ['bitch', 'fuck', 'sex', 'pimp', 'whore', 'bdsm', 'porn', 'pornography', 'piss', 'ass', 'shit', 'rape', 'chutiya', 'chod', 'chud', 'gaand', 'bhosdi', 'kutta', 'randi'];

export const isBanned = text =>
  typeof text === 'string' && text.toLowerCase().split(/[^a-z]+/).some(word => BANNED_WORDS.includes(word));
