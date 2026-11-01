import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPaise, blankCourse } from '../src/model.mjs';
test('prices convert exactly to integer paise', () => { assert.equal(toPaise('2000'), 200000); assert.equal(toPaise('9.99'), 999); assert.equal(toPaise('0'), 0); assert.equal(toPaise('0.01'), 1); });
test('reject ambiguous or invalid currency input', () => { for (const value of ['-1', '1e3', '9.999', '', '1,000', 'Infinity', '1000001']) assert.throws(() => toPaise(value)); });
test('new courses are drafts and do not share mutable lesson arrays', () => { const one = blankCourse(); one.modules.push({}); assert.equal(blankCourse().modules.length, 0); assert.equal(one.status, 'draft'); });
