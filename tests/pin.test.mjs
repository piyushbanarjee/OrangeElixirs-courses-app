import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createPinStore } from '../src/security/pinStore.mjs';
function setup() {
  const values = new Map(); let clock = 100000;
  const store = createPinStore({ storage: { getItemAsync: async key => values.get(key) || null, setItemAsync: async (key, value) => values.set(key, value) },
    digest: async value => createHash('sha256').update(value).digest('hex'), randomSalt: randomUUID, now: () => clock });
  return { store, values, advance: ms => { clock += ms; } };
}
test('missing PIN never accepts the old 1234 fallback', async () => { const { store } = setup(); assert.deepEqual(await store.verifyPin('student', '1234'), { success: false, missing: true }); });
test('PIN is hashed with a unique salt and isolated by account', async () => {
  const { store, values } = setup(); await store.savePin('one', '4321'); await store.savePin('two', '4321');
  assert.notEqual(JSON.parse(values.get('orangeelixers.pin.one')).hash, JSON.parse(values.get('orangeelixers.pin.two')).hash);
  assert.equal([...values.values()].some(value => value.includes('4321')), false);
  assert.deepEqual(await store.verifyPin('one', '4321'), { success: true }); assert.equal(await store.hasPin('three'), false);
});
test('five failures persist an escalating lockout, including for a correct PIN', async () => {
  const { store, advance } = setup(); await store.savePin('one', '4321');
  for (let i = 0; i < 5; i++) await store.verifyPin('one', '0000');
  assert.equal((await store.verifyPin('one', '4321')).retryAfterSeconds, 60);
  advance(60001);
  for (let i = 0; i < 5; i++) await store.verifyPin('one', '0000');
  assert.equal((await store.verifyPin('one', '4321')).retryAfterSeconds, 300);
  advance(300001);
  for (let i = 0; i < 5; i++) await store.verifyPin('one', '0000');
  assert.equal((await store.verifyPin('one', '4321')).retryAfterSeconds, 900);
  advance(900001);
  assert.deepEqual(await store.verifyPin('one', '4321'), { success: true });
  assert.equal((await store.verifyPin('one', '0000')).retryAfterSeconds, 0);
  for (let i = 0; i < 5; i++) await store.verifyPin('one', '0000');
  assert.equal((await store.verifyPin('one', '4321')).retryAfterSeconds, 60);
});
test('invalid identities, malformed records and failed storage fail closed', async () => {
  const { store, values } = setup(); await assert.rejects(store.savePin('', '1234')); await assert.rejects(store.savePin('one', '12'));
  values.set('orangeelixers.pin.one', '{}'); await assert.rejects(store.verifyPin('one', '1234'));
  const broken = createPinStore({ storage: { setItemAsync: async () => { throw new Error('storage unavailable'); } }, randomSalt: randomUUID, digest: async () => 'hash' });
  await assert.rejects(broken.savePin('one', '1234'), /storage unavailable/);
});
