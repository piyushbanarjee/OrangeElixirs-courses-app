import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rupees, toPaise, blankCourse, normalizeChapters, chapterCounts } from '../src/model.mjs';
import { createDemoApi } from '../src/demo.js';
test('prices convert exactly to integer paise', () => { assert.equal(toPaise('1999'), 199900); assert.equal(toPaise('1999.50'), 199950); assert.equal(rupees(199950), '₹1,999.50'); });
test('reject ambiguous or invalid currency input', () => { for (const value of ['', '19.999', '-10', '1e5', 'abc']) assert.throws(() => toPaise(value)); });
test('new courses are drafts and do not share mutable lesson arrays', () => { const a = blankCourse(), b = blankCourse(); a.modules.push({ id: 'x' }); assert.equal(a.status, 'draft'); assert.equal(b.modules.length, 0); });
test('chapters normalize order and summarize free vs paid counts', () => {
  const sorted = normalizeChapters([{ id: 'b', title: 'Paid', order: 1 }, { id: 'a', title: 'Free', order: 0, isFree: true }]);
  assert.deepEqual(sorted.map(c => [c.id, c.order, c.isFree]), [['a', 0, true], ['b', 1, false]]);
  assert.deepEqual(chapterCounts(sorted), { free: 1, paid: 1 });
});
test('demo mode supports overview conversions, chapter management, and tester grant audit', async () => {
  const api = createDemoApi();
  const overview = await api('/overview');
  assert.equal(overview.publishedCourses, 1);
  assert.equal(overview.freeChapters, 1);
  assert.equal(overview.paidChapters, 1);
  assert.equal(overview.recentConversions.length, 1);
  await api('/tester-grants', { method: 'POST', body: JSON.stringify({ email: 'newtester@example.com', accessDays: 14 }) });
  const grants = await api('/tester-grants?includeAudit=1');
  assert.ok(grants.items.some(g => g.email === 'newtester@example.com'));
  assert.ok(grants.audit.some(a => a.action === 'tester.invite'));
  const reordered = await api('/courses/sample-1/chapters/reorder', {
    method: 'PUT',
    body: JSON.stringify({ chapterIds: ['lesson-2', 'lesson-1'] }),
  });
  assert.deepEqual(reordered.modules.map(m => [m.id, m.order]), [['lesson-2', 0], ['lesson-1', 1]]);
});
