import { test } from 'node:test';
import assert from 'node:assert/strict';
import { courseInput, assertRole } from '../domain.mjs';
const draft = () => ({ title: 'Markets', description: 'Understand investing', category: 'FOUNDATION', pricePaise: 200000, accessDays: 22, status: 'draft', playProductId: '', modules: [] });
test('viewers cannot publish or manage access; legacy admin/flags do not grant authority', () => {
  assert.doesNotThrow(() => assertRole({ role: 'owner' }, true)); assert.doesNotThrow(() => assertRole({ role: 'viewer' }));
  for (const profile of [{ role: 'viewer' }, { role: 'admin' }, { isAdmin: true }, { role: 'owner', active: false }, { role: 'user' }]) assert.throws(() => assertRole(profile, true));
  assert.throws(() => assertRole({ role: 'admin' }));
});
test('course validates prices, duration, module identity and safe media addresses', () => {
  assert.equal(courseInput(draft()).currency, 'INR');
  for (const change of [{ pricePaise: -1 }, { pricePaise: 0.5 }, { accessDays: 0 }, { accessDays: 1.5 }, { status: 'unexpected' }, { title: '' }]) assert.throws(() => courseInput({ ...draft(), ...change }));
  assert.throws(() => courseInput({ ...draft(), modules: [{ id: 'one', title: 'Lesson', videoUrl: 'javascript:alert(1)' }] }));
  assert.throws(() => courseInput({ ...draft(), modules: [{ id: 'same', title: 'One' }, { id: 'same', title: 'Two' }] }));
});
test('published paid courses require lessons and a Play product reference', () => {
  assert.throws(() => courseInput({ ...draft(), status: 'published' }));
  const modules = [{ id: 'one', title: 'Lesson', videoUrl: 'https://media.example.com/video.mp4' }];
  assert.throws(() => courseInput({ ...draft(), modules, status: 'published' }));
  assert.equal(courseInput({ ...draft(), modules, status: 'published', playProductId: 'course_markets' }).modules.length, 1);
});
