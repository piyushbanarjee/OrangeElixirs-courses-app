import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rupees, toPaise, blankCourse, normalizeChapters, chapterCounts } from '../src/model.mjs';
test('prices convert exactly to integer paise', () => { assert.equal(toPaise('1999'), 199900); assert.equal(toPaise('1999.50'), 199950); assert.equal(rupees(199950), '₹1,999.50'); });
test('reject ambiguous or invalid currency input', () => { for (const value of ['', '19.999', '-10', '1e5', 'abc']) assert.throws(() => toPaise(value)); });
test('new courses are drafts and do not share mutable lesson arrays', () => { const a = blankCourse(), b = blankCourse(); a.modules.push({ id: 'x' }); assert.equal(a.status, 'draft'); assert.equal(b.modules.length, 0); });
test('chapters normalize order and summarize free vs paid counts', () => {
  const sorted = normalizeChapters([{ id: 'b', title: 'Paid', order: 1 }, { id: 'a', title: 'Free', order: 0, isFree: true }]);
  assert.deepEqual(sorted.map(c => [c.id, c.order, c.isFree]), [['a', 0, true], ['b', 1, false]]);
  assert.deepEqual(chapterCounts(sorted), { free: 1, paid: 1 });
});
