import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

test('Workspace receives session prop passed from App', () => {
  const source = readFileSync(resolve(import.meta.dirname, '../src/main.jsx'), 'utf8');
  const workspaceMatch = source.match(/function\s+Workspace\s*\(\s*\{([^}]*)\}\s*\)/);
  assert.ok(workspaceMatch, 'Workspace component should destructure props');
  const props = workspaceMatch[1].split(',').map(p => p.trim().split('=')[0].trim()).filter(Boolean);
  assert.ok(props.includes('session'), `Workspace props must include session, got: ${props.join(', ')}`);
  assert.match(source, /<Workspace[\s\S]*?session=\{session\}/, 'App must pass session={session} to Workspace');
  assert.match(source, /<CoursesPanel[\s\S]*?session=\{session\}/, 'Workspace must pass session={session} to CoursesPanel');
});
