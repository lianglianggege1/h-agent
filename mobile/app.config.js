module.exports = ({ config }) => ({
  ...config,
  ios: { ...config.ios, appleTeamId: process.env.APPLE_TEAM_ID ?? config.ios?.appleTeamId },
  plugins: [
    ...config.plugins,
    './with-ios-metro',
    [
      'expo-build-properties',
      { android: { usesCleartextTraffic: process.env.EXPO_PUBLIC_LAN === '1' } },
    ],
  ],
});
