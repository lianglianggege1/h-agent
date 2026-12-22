module.exports = {
  name: "H Agent Local",
  icon: "./assets/icon.png",
  slug: "h-agent-local",
  scheme: "hagentlocal",
  version: "0.1.0",
  platforms: ["ios", "android"],
  userInterfaceStyle: "light",
  ios: {
    bundleIdentifier: "com.hagent.local.ios",
    appleTeamId: process.env.APPLE_TEAM_ID,
    supportsTablet: false,
  },
  android: {
    package: "com.hagent.local.android",
    allowBackup: false,
    blockedPermissions: ["android.permission.RECORD_AUDIO"],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-sqlite",
    [
      "expo-image-picker",
      {
        microphonePermission: false,
        photosPermission: "选择需要识别的图片",
        cameraPermission: "拍摄需要识别的文档",
      },
    ],
  ],
};
