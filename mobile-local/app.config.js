module.exports = {
  name: "H Agent Local",
  icon: "./assets/icon.png",
  slug: "h-agent-local",
  scheme: "hagentlocal",
  version: "0.6.0",
  platforms: ["ios", "android"],
  userInterfaceStyle: "light",
  ios: {
    bundleIdentifier: "com.hagent.local.ios",
    appleTeamId: process.env.APPLE_TEAM_ID,
    supportsTablet: false,
    buildNumber: "7",
    infoPlist: {
      NSCalendarsFullAccessUsageDescription:
        "查询你指定日期的日程，确认后发送查询结果。",
      NSCalendarsWriteOnlyAccessUsageDescription: "按你的要求添加日历事件。",
      NSCalendarsUsageDescription: "按你的要求创建或查询日历事件。",
      NSRemindersFullAccessUsageDescription: "按你的要求添加系统提醒事项。",
      NSRemindersUsageDescription: "按你的要求添加系统提醒事项。",
      NSContactsUsageDescription:
        "按姓名查找联系人，由你选择是否分享搜索结果。",
      NSLocationWhenInUseUsageDescription:
        "获取当前位置、查询附近地点或当地天气。",
      NSPhotoLibraryUsageDescription: "查找你授权的照片或选择需要识别的图片。",
      NSCameraUsageDescription: "拍摄二维码或需要识别的文档。",
    },
  },
  android: {
    package: "com.hagent.local.android",
    allowBackup: false,
    versionCode: 7,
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
        photosPermission: "查找你授权的照片或选择需要识别的图片。",
        cameraPermission: "拍摄二维码或需要识别的文档。",
      },
    ],
  ],
};
