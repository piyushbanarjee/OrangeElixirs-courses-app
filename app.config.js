const app = require('./app.json').expo;

module.exports = () => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  if (!iosClientId) return app;
  const iosUrlScheme = iosClientId.split('.').reverse().join('.');
  return {
    ...app,
    plugins: app.plugins.map(plugin => plugin === '@react-native-google-signin/google-signin'
      ? [plugin, { iosUrlScheme }]
      : plugin),
  };
};
