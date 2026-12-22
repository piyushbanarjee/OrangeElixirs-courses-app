// Dependencies are injected so lockout and account isolation can be tested without a device.
export function createPinStore({ storage, digest, randomSalt, now = Date.now }) {
  const keyFor = (uid) => {
    if (!uid) throw new Error('Please sign in with Google first.');
    return `orangeelixers.pin.${uid}`;
  };
  const read = async (uid) => {
    const value = await storage.getItemAsync(keyFor(uid));
    if (!value) return null;
    const record = JSON.parse(value);
    if (record.version !== 1 || typeof record.hash !== 'string' ||
        typeof record.salt !== 'string' || !Number.isInteger(record.attempts) ||
        record.attempts < 0 || !Number.isFinite(record.lockedUntil)) {
      throw new Error('Unable to read your PIN. Please sign out and sign in again.');
    }
    return record;
  };
  const write = (uid, record) => storage.setItemAsync(keyFor(uid), JSON.stringify(record));
  return {
    async clearPin(uid) { await storage.deleteItemAsync(keyFor(uid)); },
    async hasPin(uid) { return Boolean(await read(uid)); },
    async savePin(uid, pin) {
      keyFor(uid);
      if (!/^\d{4}$/.test(pin)) throw new Error('Enter a four-digit PIN.');
      const salt = randomSalt();
      await write(uid, { version: 1, salt, hash: await digest(`${salt}:${pin}`), attempts: 0, lockouts: 0, lockedUntil: 0 });
    },
    async verifyPin(uid, pin) {
      const record = await read(uid);
      if (!record) return { success: false, missing: true };
      const time = now();
      if (record.lockedUntil > time) {
        return { success: false, retryAfterSeconds: Math.ceil((record.lockedUntil - time) / 1000) };
      }
      if (record.lockedUntil) record.attempts = 0;
      const lockouts = Number.isInteger(record.lockouts) ? record.lockouts : 0;
      if (/^\d{4}$/.test(pin) && await digest(`${record.salt}:${pin}`) === record.hash) {
        await write(uid, { ...record, attempts: 0, lockouts: 0, lockedUntil: 0 });
        return { success: true };
      }
      const attempts = record.attempts + 1;
      const hitLimit = attempts >= 5;
      const nextLockouts = hitLimit ? lockouts + 1 : lockouts;
      const lockMs = hitLimit ? Math.min(900000, 60000 * Math.pow(5, Math.min(nextLockouts - 1, 2))) : 0;
      const lockedUntil = lockMs ? time + lockMs : 0;
      await write(uid, { ...record, attempts, lockouts: nextLockouts, lockedUntil });
      return { success: false, retryAfterSeconds: lockMs ? Math.ceil(lockMs / 1000) : 0 };
    },
  };
}
