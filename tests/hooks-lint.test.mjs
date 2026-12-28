import test from 'node:test';
import assert from 'node:assert/strict';
import { ESLint } from 'eslint';

test('critical screens and admin portal pass no-undef and react-hooks/exhaustive-deps', async () => {
  const eslint = new ESLint();
  const results = await eslint.lintFiles([
    'admin-portal/src/main.jsx',
    'src/screens/CourseDetailsScreen.js',
    'src/screens/PinSetupScreen.js',
    'src/screens/PinLoginScreen.js',
    'src/screens/SplashScreen.js',
  ]);
  const errors = results.flatMap(result =>
    result.messages
      .filter(msg => msg.severity === 2)
      .map(msg => `${result.filePath}:${msg.line}:${msg.column} [${msg.ruleId}] ${msg.message}`),
  );
  assert.deepEqual(errors, []);
});
