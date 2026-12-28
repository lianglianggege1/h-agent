# H Agent Local

仓库内独立的 iOS / Android 客户端。应用标识分别为 `com.hagent.local.ios` 和 `com.hagent.local.android`。可与原版 `mobile/` 共存。无需登录或启动 h-agent 服务。

## 当前能做什么

- 从「对话」进入历史或新建会话。支持流式、停止、重试、编辑后重新发送、Markdown、代码和表格。调用 MiniMax-M4 时发送最近对话、已启用的匹配资料和本次附件。
- 「智能体」提供通用、专家、协作、计划和故事五个入口。专家模式选择得分最高的领域，协作模式选取 Jev 得分至少 0.6 的领域，每批最多两位，点击执行记录查看各自结果。若决策接口不可用则尝试 MiniMax 路由并显示来源。
- 用户要求记住内容时，模型可提出 save_note 请求。「任务」和对话中均能接受或拒绝。只读模式不提供写入工具。已批准的记忆会加入之后的模型请求。
- 「资源」管理知识、记忆、提示词和文本技能。手动添加的资料默认停用。可直接附到一次提问，或启用后按内容匹配。支持文本导入、拍照、图片和 PDF 按页识别。一次导入至多 20 页，对每一页分别确认上传。OCR 默认复核前 30 个区块，分数低于 0.9 或没有有效评分时需要人工确认。可编辑或局部重识别。
- 本版用 SQLite 存储消息、执行记录、待审批内容、资料和 OCR 作业。退出后生成中的回答标为中断，重新打开可重试。已取得任务号的整页 OCR 可续查。关闭 App 后不保证继续运行。
- 暂未包含完整文档画布、所有领域流程、完整技能版本管理、后台自动化、媒体编辑、远程工具目录或跨设备同步。未集成账号、群聊、Mem0、外呼和语音对话。

## 对话工具

点「智能体 → 工具箱」或「对话 → ＋ → 查看工具箱」查看当前可用工具。可直接提问，也可以点选工具填入指令。标准模式共 31 项，只读模式 21 项。对话中的「执行记录」显示实际调用及部分结果。协作模式下由主助手调用工具，分析分支没有工具权限。

| 功能 | 工具 | 手机端行为 |
|---|---|---|
| 联网 | web_search | 使用 [MiniMax 搜索](https://github.com/MiniMax-AI/MiniMax-Coding-Plan-MCP/blob/main/minimax_mcp/server.py)，复用对话密钥。通用助手默认自动搜索，可在设置中关闭，选择立即保存到本机。其他助手每次确认后发送关键词。需要该密钥具有搜索权限。 |
| 会话文件 | list_files、read_file、grep_files、write_file、edit_file、move_file、delete_file、send_file_to_chat | SQLite 保存会话内的文本版本，移除前确认，历史卡片保留。删除会话时文件一并移除。交付仅在本会话展示，导出时由用户选择去向。 |
| 文本命令 | execute_shell | 在会话文件上解释 pwd、ls、cat、grep、head、tail、sort、uniq、wc 和管道。没有系统 Shell、脚本执行、环境变量或任意设备路径访问权限。 |
| 文档 | list_document_inputs、parse_document、read_session_document、generate_document | 读取本轮所选文本资料。可生成 Markdown、纯文本、Word 文件。Word 支持标题、段落，其余 Markdown 保留原文。 |
| 识别 | ocr_document、review_ocr | 先在资源页导入图片或 PDF，再从对话的 ＋ 选择单页。未识别的页面需要确认后上传 ModelBest。选择已识别页会复用其结果。返回文字会用于 MiniMax 回答，低置信度内容仍需人工核对。 |
| 知识 | knowledge_list、knowledge_search、knowledge_read、knowledge_save | 检索已启用的本地资料，点击确认后可保存并启用新条目。 |
| 记忆与技能 | memory_search、save_note、list_skills、read_skill | 查询已启用的本地记忆或技能。记忆写入保留待审批流程。 |
| 图表 | show_chart、read_chat_chart、get_chart_option_guide | 在对话内显示 Apache ECharts，点选分类查看数值、切换图形或导出 CSV。 |
| 图片与视频 | generateImage、generate_video、list_video_tasks、query_video_task | 文字生成图片、提交 6 秒视频、查询本会话的视频任务。每次生成前显示提示词并请求确认，可能产生费用。用户需具备相应的 MiniMax 权限。媒体链接可能过期。 |

### 聊天内图表

图表由本机 Node.js 中的 Apache ECharts 生成 SVG，React Native 展示并处理点按。数据保存在当前会话，重开时可离线渲染。工具默认使用柱状图，支持折线、面积和饼图。每张图最多 80 项、4 组数据，饼图仅支持单组非负且总和大于零的数据。旧版的单组图表也可以在聊天中切换图形。

助手回复中的 `echarts` 或 `echart` Markdown 代码块可以用标准 JSON 描述常用的分类轴、同类型数值系列或饼图。只提取图表类型、标题、分类与系列数据。应用不会执行脚本或加载配置中的外部资源，无法解析的代码块保留原文。

可试用以下问题。

- “联网搜索 SQLite documentation，把官网链接整理成 Word 文件给我。”
- “新建 list.txt，写入三行苹果、梨、苹果。用管道排序去重，告诉我结果。”
- “用 ECharts 画一张折线图比较一到三月的销量。今年分别为 12、18、15 件，去年为 10、13、14 件。”

## 从源码构建

使用 Node.js 24、npm、curl、unzip。Apple 平台需 Xcode、CocoaPods 和开发签名，Android 需 SDK、NDK、CMake 和 JDK 17。使用自定义原生构建，Expo Go 不包含 NodeMobile。

```sh
cd mobile-local
npm ci
npm ci --prefix agent
npm test
npm run typecheck
npm run lint
npm run prebuild
```

首次 prebuild 从 [digidem/nodejs-mobile](https://github.com/digidem/nodejs-mobile/releases/tag/v24.24.0-0) 获取两个平台的 24.24.0-0 运行库并核对 SHA-256。原生工程由 Expo 生成。后续只修改 Agent 时，执行 `npm --prefix agent run build` 后重新打包 App。修改原生依赖后再运行预构建。

iOS 在 ios 目录执行 `pod install`，打开 HAgentLocal.xcworkspace 选择自己的团队，也可在预构建前配置 APPLE_TEAM_ID。发布配置内含 JS 资源，可脱离 Metro。Android ARM64 测试包可在 android 目录执行 `./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a`。生成项目的默认测试签名只用于本地开发。

开发环境使用 8087 端口，避免与原 App 冲突。

## 配置模型

从历史会话、助手选择器或资源页打开设置，可以逐项录入密钥。密钥通过 expo-secure-store 保存。手机联网直连 API，供应商可能计费。文件导入与页面预览留在本机，点击 OCR 会向 ModelBest 上传相应图像，专家分配将提问发送给 TypeSafe。自动化测试只使用模拟请求。模型调用会将所选附件、调用结果和相关上下文发给 MiniMax。

在 Mac 上也可以通过 USB 配置本人的 iPhone。首次打开 App 等待本地运行环境就绪，保持应用在前台，在本目录运行以下命令。

```sh
node scripts/provision-ios.mjs iPhone
```

脚本只读取仓库根目录 .env 的 API_KEY、TYPESAFE_API_KEY、MODELBEST_API_KEY。使用运行中的手机生成的公钥逐项加密，再经 devicectl 复制密文到指定新应用容器。设备导入后清理密文。不要把 .env 放进移动工程。iPhone 重启进程后需重新生成和传输尚未导入的密文。Android 暂用设置页录入。

## 工程结构

- src/ 是 React Native 界面和数据访问层。Hermes 通过原生模块把命令发到同进程的 Node 工作线程，走本地双向套接字，无监听端口。
- agent/ 是独立 npm 工程。LangGraph 编排，AgentScope 执行，LangChain Core 组装模型输入。esbuild 将工作线程打包成 runtime.cjs。凭据只传给固定地址的网络适配器，不加入会话或提示词。
- modules/agent-runtime/ 启动运行时、连接消息通道及渲染文档页面。SQLite 由应用侧统一写入，避免依赖移动 Node 的 SQLite 编译选项。
- scripts/check-package.mjs 对本机生成的 .app 或 .apk 校验运行包，并扫描仓库配置中的已知明文密钥。
