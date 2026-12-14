module.exports = ({ config }) => ({
  ...config,
  plugins: [
    ...config.plugins,
    [
      'expo-build-properties',
      { android: { usesCleartextTraffic: process.env.EXPO_PUBLIC_LAN === '1' } },
    ],
  ],
});
