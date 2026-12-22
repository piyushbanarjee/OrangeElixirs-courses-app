const app = require('./app.json').expo;

module.exports = () => {
  const buildProfile = process.env.EAS_BUILD_PROFILE || '';
  if (buildProfile === 'production' && process.env.EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY) {
    throw new Error('EXPO_PUBLIC_REVENUECAT_TEST_STORE_KEY must not be set in EAS production builds.');
  }

  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const baseConfig = !iosClientId
    ? app
    : {
        ...app,
        plugins: app.plugins.map(plugin => (
          plugin === '@react-native-google-signin/google-signin'
            ? [plugin, { iosUrlScheme: iosClientId.split('.').reverse().join('.') }]
            : plugin
        )),
      };

  return {
    ...baseConfig,
    extra: {
      ...baseConfig.extra,
      appEnv: buildProfile || (process.env.NODE_ENV === 'production' ? 'production' : 'development'),
    },
  };
};
