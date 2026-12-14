# H Agent 手机端 2.0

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

项目脚本使用 Metro 8085，避开本地 Nacos 控制台的 8081 端口。用 USB 真机调试时可运行 `npm run android -- --device` 或 `npm run ios -- --device`。iOS 真机需要选择签名团队。开发构建依赖 Metro，后续可用 npm start 启动。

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
3. 从相册、相机和文件选择器添加多个附件。发送后，在 PC 核对消息和附件。
4. 退出登录再切换账号，检查首页、审批和对话列表无残留。

## 2.0 聊天范围

- 在「助手」里按名称、领域和标签查找。列表来自 `/api/agents` 和 `/api/chat/system-prompts`。创建时使用实际 agentId，个人助手同时携带 promptId。协作与订单助手默认采用标准审批模式。已有会话继续使用服务端保留的配置。
- 单聊、协作与子助手共用 AG-UI。思考与步骤来自服务端公开的进度事件，回答来自文本增量。没有推送思考的模型只显示实际返回的内容。切回前台使用 observe 恢复，历史支持向上分页。支持暂停、继续、停止、编辑上条消息、附件、审批、执行计划、订单和自动化提案。
- 「助手」和「对话」都可进入团队聊天。群聊支持 @ 成员和引用回复。选择成员进入私聊。Matrix 的进度事件实时更新，完整回复到达后在客户端分段展示。首次同步最多拉取每个房间最近 100 条事件，本次打开最多保留 300 条合并后的消息。
- 团队功能需要 Synapse、开启 MATRIX_TEAM_ENABLED 的 backend 和 other-agents。开发时若后端返回 localhost，App 将其映射为登录服务的主机，保留 Matrix 端口。生产环境请单独配置设备可达的 HTTPS Matrix 地址。应用凭据和 Matrix 凭据分别用于对应服务。
- A2A 远端助手要求 Nacos 和 other-agents 先完成注册。实际助手列表随服务器配置和登录账号变化。仅本地体验时使用演示数据，无法接入真实团队。
- 首页、会话、审批和任务在前台定期同步。服务地址、邮箱和访问令牌保存在 SecureStore。Matrix 会话保留在内存中，分享的附件会下载到应用缓存。
- 在对话右上角打开菜单，可以切换历史会话、同步、删除会话或新建会话。通用助手支持切换和管理提示词、管理知识库。切换提示词会创建新会话。其他助手可查看拓扑。协作进度固定在对话顶部，点开分支可查看委托和子助手，失败时可将原委托填回输入框重试。
- 通用、协作和计划执行助手的菜单提供文档画布和处理任务。可以导入已复核的文稿、保存、续写、引用选区、导出 Word，或核对识别结果。导入前需使用空白画布。出现版本冲突时先保留本地修改，再选择是否重新载入。
- 通过消息下方的「引用到输入框」复用历史文件和媒体。订单支持搜索、发送卡片和引用工单。自动化提案支持编辑、试跑、确认和放弃，实际可用性取决于服务端配置。
- 简单柱状图、折线图和饼图可点按查看数值。复杂图表使用服务端提供的数据表或系列数据。语音通话和系统推送仍未接入。
