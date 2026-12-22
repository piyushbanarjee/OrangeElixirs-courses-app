import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDisplayName, isReservedDisplayName, isBanned } from '../src/domain/accountValidation.js';

test('validateDisplayName accepts normal student names including Indian names containing admin substring', () => {
  assert.deepEqual(validateDisplayName('  Padmini Rao  '), { valid: true, name: 'Padmini Rao' });
  assert.deepEqual(validateDisplayName('Aarav Sharma'), { valid: true, name: 'Aarav Sharma' });
});

test('validateDisplayName rejects reserved brand/staff names, #/@ characters, and banned words', () => {
  for (const reserved of ['Orange Elixirs', 'Orange  Elixers', '0range Elixirs', 'Or\u200bange Elixirs', 'Adm1n', 'Mod erator', 'Administrator']) {
    assert.equal(isReservedDisplayName(reserved), true);
    assert.equal(validateDisplayName(reserved).valid, false);
  }
  assert.equal(validateDisplayName('Rahul #a1b2').valid, false);
  assert.equal(validateDisplayName('Rahul @admin').valid, false);
  assert.equal(isBanned('Sensex asset class passive'), false);
  assert.equal(validateDisplayName('Student fuck').valid, false);
  assert.equal(validateDisplayName('A').valid, false);
});
