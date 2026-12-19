const { withPodfile } = require('@expo/config-plugins');

module.exports = config => withPodfile(config, mod => {
  const contents = mod.modResults.contents;
  const marker = '  # Google sign-in modular dependencies';
  if (contents.includes(marker)) return mod;
  const target = /^target ['"][^'"]+['"] do$/m;
  if (!target.test(contents)) throw new Error('Could not find the Expo iOS target in the Podfile.');
  mod.modResults.contents = contents.replace(target, line => [
    line,
    marker,
    "  pod 'GoogleUtilities', :modular_headers => true",
    "  pod 'RecaptchaInterop', :modular_headers => true",
  ].join('\n'));
  return mod;
});