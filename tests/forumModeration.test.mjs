import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBanned } from '../src/domain/forumModeration.js';

test('whole-word moderation allows market terms and blocks profanity', () => {
  for (const ok of ['Sensex outlook today', 'Asset allocation class', 'Passive income ideas', 'Classic candlestick setup']) {
    assert.equal(isBanned(ok), false, ok);
  }
  for (const bad of ['what the fuck', 'stop talking shit!', 'SEX?', 'total ass']) {
    assert.equal(isBanned(bad), true, bad);
  }
});
