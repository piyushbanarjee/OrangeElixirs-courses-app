import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBanned, validateDisplayName } from '../src/domain/forumModeration.js';
import { disambiguateUsers } from '../src/domain/userDisplay.js';

test('whole-word moderation allows market terms and blocks profanity', () => {
  for (const ok of ['Sensex outlook today', 'Asset allocation class', 'Passive income ideas', 'Classic candlestick setup']) {
    assert.equal(isBanned(ok), false, ok);
  }
  for (const bad of ['what the fuck', 'stop talking shit!', 'SEX?', 'total ass']) {
    assert.equal(isBanned(bad), true, bad);
  }
});

test('display name validation enforces length, profanity, and reserved staff terms', () => {
  assert.deepEqual(validateDisplayName('  Rahul Sharma  '), { valid: true, name: 'Rahul Sharma' });
  assert.equal(validateDisplayName('A').valid, false);
  assert.equal(validateDisplayName('Orange Elixirs Support').valid, false);
  assert.equal(validateDisplayName('Course Admin').valid, false);
  assert.equal(validateDisplayName('Forum Moderator').valid, false);
  assert.equal(validateDisplayName('Bad fuck name').valid, false);
});

test('disambiguateUsers appends UID suffix only for colliding non-official usernames', () => {
  const format = disambiguateUsers([
    { username: 'Rahul Sharma', authorUid: 'uid-aaaa1111' },
    { username: 'Rahul Sharma', authorUid: 'uid-bbbb2222' },
    { username: 'Meera Patel', authorUid: 'uid-cccc3333' },
    { username: 'Orange Elixirs', authorUid: 'staff-1', official: true },
    { username: 'Orange Elixirs', authorUid: 'staff-2', official: true },
  ]);
  assert.equal(format({ username: 'Rahul Sharma', authorUid: 'uid-aaaa1111' }), 'Rahul Sharma #1111');
  assert.equal(format({ username: 'Rahul Sharma', authorUid: 'uid-bbbb2222' }), 'Rahul Sharma #2222');
  assert.equal(format({ username: 'Meera Patel', authorUid: 'uid-cccc3333' }), 'Meera Patel');
  assert.equal(format({ username: 'Orange Elixirs', authorUid: 'staff-1', official: true }), 'Orange Elixirs');
});
