# H Agent 手机端 0.1

独立的 React Native + Expo 工程，仅启用 iOS 和 Android。App 直接请求 Spring Boot 的 /api，PC 的 Next.js 进程无需运行。原生工程由 Expo Prebuild 根据 app.json 和 app.config.js 生成，ios/ 和 android/ 不入库。

![首页、审批对话与任务页设计稿，示例数据](./design.png)

## 第一次使用

登录页选择「先体验 App」即可在设备上试用首页、发消息、查看任务和审批。回复来自本地示例，文件不会上传，退出体验后清空。要使用真实服务，在「我的」退出体验，输入手机可达的 HTTPS 服务根地址和已有账号，拖动拼图登录。服务地址不含 /api。请使用包含本次审批接口的后端版本。

## 本地运行

在 mobile 目录下使用 Node 24 和 npm。首次运行先安装锁定版本的依赖。

```sh
npm ci
# Android SDK、JDK 和已连接的设备或已启动的模拟器
npm run android
# macOS、完整 Xcode、CocoaPods 和 iOS 模拟器
npm run ios
```

用 USB 真机调试时可运行 npx expo run:android --device 或 npx expo run:ios --device。iOS 真机需要选择签名团队。开发构建依赖 Metro，后续可用 npm start 启动。

可用 .env.local 设置 EXPO_PUBLIC_API_URL 预填服务地址。仅开发测试时，可另设 EXPO_PUBLIC_LAN=1 并重新生成原生工程，允许指定私网 IP 的明文 HTTP。请仅用隔离网络和测试账号。Android 模拟器访问开发机可填 http://10.0.2.2:8083。真机填电脑局域网地址，localhost 指向手机自身。公开配置中不要放密钥。

## 独立安装

eas.json 提供 preview 内部分发配置。完成 Expo 项目关联及签名配置后，在 mobile 目录按需执行以下命令。云构建会上传项目，请先检查上传范围和敏感文件。iOS 内部分发需要有效的签名及已登记的测试设备。

```sh
npx eas-cli@latest build --platform android --profile preview
npx eas-cli@latest build --platform ios --profile preview
```

Android preview 产出 APK。iOS simulator 配置仅供模拟器使用。构建前确认应用标识 com.hagent.personal 与签名账号匹配。

## 验证

```sh
npm run typecheck
npm run lint
npm test
npx expo export --platform ios --platform android
```

export 检查两端 JS 和资源，不能替代原生编译和安装。真机验收建议覆盖以下操作。

1. 从 PC 发起协作，手机登录同一账号，从「任务」点开审批，核对工具和操作摘要，确认或拒绝，验证 PC 端状态。
2. 在手机发起长回复，切到后台再回来。核对消息无重复，停止按钮会中止服务端执行。
3. 分别从相册、相机和文件选择器添加单个附件。发送后，在 PC 核对消息和附件。
4. 退出登录再切换账号，检查首页、审批和对话列表无残留。

## 首版范围

- 首页汇总最近会话、待审批、文档、视频和自动化任务。任务状态来自 /api/workspace/tasks，跨会话审批来自 /api/chat/approvals/pending。前台每 45 秒刷新，回到前台和下拉时同步。
- 通用助手和协作助手可新建对话，历史会话可继续。AG-UI 用 SSE 接收文本，重连使用 observe，单次读取最近 100 条消息。审批在会话中二次确认。
- 首版展示纯文本与部分图片预览。复杂 Markdown、文档复核、完整媒体播放器、语音通话和系统推送暂未接入。文档待确认需回 PC 处理。
- 仅保存服务地址、邮箱和访问令牌到 SecureStore。登录过期需要重新登录。
