import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANNED_WORDS, isBanned, isReservedDisplayName, validateDisplayName } from '../src/domain/forumModeration.js';
import {
  BANNED_WORDS as SERVER_BANNED_WORDS,
  isBannedText as serverIsBannedText,
  isReservedDisplayName as serverIsReservedDisplayName,
  userTagForUid as serverUserTagForUid,
  validateDisplayName as serverValidateDisplayName,
} from '../admin-portal/functions/domain.mjs';
import { formatUserDisplay, userTagForUid } from '../src/domain/userDisplay.js';

test('whole-word moderation allows market terms, blocks profanity, and matches server list', () => {
  assert.deepEqual(BANNED_WORDS, SERVER_BANNED_WORDS);
  for (const ok of ['Sensex outlook today', 'Asset allocation class', 'Passive income ideas', 'Classic candlestick setup']) {
    assert.equal(isBanned(ok), false, ok);
    assert.equal(serverIsBannedText(ok), false, ok);
  }
  for (const bad of ['what the fuck', 'stop talking shit!', 'SEX?', 'total ass']) {
    assert.equal(isBanned(bad), true, bad);
    assert.equal(serverIsBannedText(bad), true, bad);
  }
});

test('display name validation allows Padmini Rao, rejects evasions, and stays synced with server', () => {
  for (const allowed of ['  Rahul Sharma  ', 'Padmini Rao']) {
    assert.deepEqual(validateDisplayName(allowed), { valid: true, name: allowed.trim() });
    assert.equal(serverValidateDisplayName(allowed), allowed.trim());
    assert.equal(isReservedDisplayName(allowed), false);
    assert.equal(serverIsReservedDisplayName(allowed), false);
  }
  const rejected = [
    'A',
    'Orange Elixers',
    'Orange Elixirs Support',
    'Orange  Elixirs',
    '0range Elixirs',
    'O\u200brange E\u200clixirs',
    'A\u200bdmin',
    'Course Admin',
    'Administrator',
    'Adm1n',
    'Forum Moderator',
    'Mod erator',
    'Rahul #a1b2',
    'Rahul @admin',
    'Rahul @student',
    'Bad fuck name',
  ];
  for (const candidate of rejected) {
    assert.equal(validateDisplayName(candidate).valid, false, candidate);
    assert.throws(() => serverValidateDisplayName(candidate), candidate);
  }
});

test('formatUserDisplay and userTagForUid assign a fixed consistent tag to non-official users', () => {
  const uidA = 'uid-aaaa1111';
  const uidB = 'uid-bbbb2222';
  const tagA = userTagForUid(uidA);
  const tagB = userTagForUid(uidB);
  assert.match(tagA, /^[a-z0-9]{4}$/);
  assert.equal(tagA, serverUserTagForUid(uidA));
  assert.equal(tagB, serverUserTagForUid(uidB));
  assert.notEqual(tagA, tagB);
  assert.equal(formatUserDisplay({ username: 'Rahul Sharma', authorUid: uidA }), `Rahul Sharma #${tagA}`);
  assert.equal(formatUserDisplay({ username: 'Rahul Sharma', authorTag: 'xy99', authorUid: uidA }), 'Rahul Sharma #xy99');
  assert.equal(formatUserDisplay({ username: 'Rahul Sharma', tag: 'xy99', id: uidA }), 'Rahul Sharma #xy99');
  assert.equal(formatUserDisplay({ username: 'Orange Elixirs', authorUid: 'staff-1', official: true }), 'Orange Elixirs');
});
