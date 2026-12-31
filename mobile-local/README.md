# H Agent Local

仓库内独立的 iOS / Android 客户端。应用标识分别为 `com.hagent.local.ios` 和 `com.hagent.local.android`。可与原版 `mobile/` 共存。无需登录或启动 h-agent 服务。

## v0.6.0 微信和支付宝账单

在「资源 → 账单 → 选择文件」打开微信或支付宝导出的个人对账文件。支持 UTF-8、GB18030 的 CSV，XLSX，以及包含一份账单的 ZIP（包括密码保护的 ZIP）。文件上限 25 MB，最多 60,000 行，解压内容上限 64 MB。XLSX 读取第一个含交易明细的工作表。仅在手机上解压和解析，不调用 OCR。输入的解压密码不保存。

先核对预览，再确认写入。重复导入会跳过相同记录，交易状态等发生变化时以本次导入为准。没有可用流水号的记录根据交易字段及同类交易出现次数匹配。金额或日期无效的行会跳过，预览显示前几个异常记录的位置。导入时间段不代表期间所有账单都已收齐。清除账单不会删除原始文件或已有对话。

通用助手和协作助手可以直接回答「上个月我在哪些商家消费最多」「按平台比较每月支出，画成折线图」。在「资源 → 工具授权中心 → 其他工具」开关 `local_sql_query`，无需逐次确认。在本机模式下，Qwen 每轮可选择执行一次 SQL。云端模式支持多轮工具调用及协作分工。

### 查询与隐私

- 账单单独保存在应用私有目录的 `bills.db`，排除系统备份。iOS 使用文件保护。数据库没有额外启用 SQLCipher。应用在入库前对长号码、邮箱作遮盖，用设备安全存储中的随机密钥生成交易号和部分个人交易对方的稳定化名。对方账号列不入库。自由文本和商户识别依赖规则，无法保证完全匿名。
- **云端模型会收到它查询的脱敏结果，包括所选明细。** 智能判断也可能调用云端。只希望本机处理时，在对话中明确选择 Qwen3-4B。工具执行记录不保存 SQL 结果正文，回答中引用的内容会随对话保留。
- 工具参数为 `database: "bills"` 和 `sql`。仅允许在独立只读连接上查询 `bill_transactions`，允许 CTE、聚合、联表和窗口函数。最多返回 100 行，长结果会标记截断。统计全部数据时在 SQL 中聚合，明细可分页。
- 金额按非负整数分存储，收支方向单独保存。用 `yuan(sum(amount_cent))` 得到精确的元字符串。月份按文件中的本地时间划分。两平台的状态、交易分类不同，分析消费前应区分退款、转账和未完成交易。下面的示例按原始状态分别汇总支出，未抵扣退款。

```sql
SELECT platform, substr(transaction_time, 1, 7) AS month, status,
       count(*) AS transactions, yuan(sum(amount_cent)) AS amount
FROM bill_transactions
WHERE direction = '支出'
GROUP BY platform, month, status
ORDER BY month DESC, platform;
```

## v0.5.0 手机工作台

- **对话**　点顶部标题切换助手或开启只读探索。左上角查看历史，右上角新建同类会话。输入框里的「＋」可添加资料或选择工具。
- **智能体**　按名称、领域或能力搜索。点右侧筛选按钮可查看最近使用、个人助手、通用与协作、领域专家。在「资源 → 提示词」启用个人提示词后即可选择对应助手。
- **任务**　查看最近运行、待审批和提醒。有待审批的记忆时优先打开审批列表，核对所属助手与会话后再保存。
- **资源**　长期记忆、技能、知识库、提示词和文档与 OCR 分开管理。右上角打开模型设置。

### 记忆与技能文件

「资源 → 长期记忆」默认打开当前助手的 `MEMORY.md`，点助手名称可切换文件。通用助手、协作助手、领域专家、个人助手和子助手各自保存记忆。旧版无法确定归属的内容需要手动分配。启用后，云端处理时可能会将对应助手的记忆发给模型。

「资源 → 技能」可查看内置技能，创建或导入个人 `SKILL.md`。个人技能先保存为草稿，发布后再选择生效版本。草稿不会自动发给模型。

## 助手和工作流

对照原版的 `AgentDefinitionConfig`、`ExpertAssistantWorkflow`、`AgentPromptComposer` 和 `mobile/src/app/chat.tsx`。在新对话中选择通用助手、协作助手或领域专家。在「智能体」页搜索个人助手、专业助手或最近使用的助手。原有 SQLite 会话键保持不变。

| 原版注册项 | 手机端行为 |
|---|---|
| standard-chat | LangChain 和 LangGraph 处理模型、工具循环及流式回复。启用的提示词会成为独立个人助手。按需读取知识、技能和记忆。 |
| harness-agent | 云端模式下，由手机内的 AgentScope TypeScript 父助手按需调用 agent_spawn，委派给任务规划师、资料研究员、代码审查员或通用协作助手，等待结果后汇总。点击分工卡片可看每项任务和结果。 |
| export-assistant | Jev 独立判断医疗、法律、技术三个领域，达到 0.6 即参与。无匹配时追问。汇总保留分歧并标明缺失意见。路由分数只衡量领域匹配度。 |
| plan-execution-assistant | 创建或修订 1 到 8 步的计划，保存草稿，按序执行并汇总。受阻可继续，已完成步骤会保留。文档交付沿用客户端工具。 |
| story-chat-agent | 补齐主题、风格和受众，创作、适配受众、编辑和评分，目标 0.8，最多五轮。 |
| car-rental-assistant | 补齐客户和车辆信息，再判断拖车和消防、医疗、警务需求。只提供信息，不调度救援。 |
| banker-agent | 进程内模拟美元账户，支持开户、余额查询及存取演示。不会操作真实资金。 |
| evening-planner-agent | 分别推荐三份餐食和三部电影，再按序配对。 |

协作会话在首次发送前选择批准模式。标准审批会在聊天中询问文件编辑，自动接受编辑仅豁免普通文件编辑。只读探索移除写入工具。自动拒绝模式拒绝需要审批的操作。完全放行可跳过会话文件和搜索审批，设备隐私、付费生成、知识与记忆保存及系统授权仍受独立保护。

手机端没有嵌入 JVM 或连接原版服务。协作者是会话内的只读子任务，未实现服务端跨进程后台队列、动态注册、远程 A2A 和订单系统。仅本机模式用 Qwen 串行完成分工，受上下文和本机工具集限制。

「模型设置 → 密钥与测试 → Jev 决策模型 → 测试连接」用固定示例检查当前设备的真实连接，不附带聊天记录，也不使用备用路由。常规路由等待 2 秒，网络超时或临时不可用时可用 MiniMax 多选。认证失败、明确拒绝或权限不足时停止。诊断仅显示预设错误分类，不把服务端错误正文写入会话。

## 对话模型选择

点输入框内的模型名称切换模型，无需新建对话。每个会话独立保存手动选择，切换只影响接下来的提问和重试。回答生成期间不能切换。新对话在本地模型已启用时默认「智能判断」，否则默认 MiniMax。

| 选项 | 行为 |
|---|---|
| 智能判断 | 由 Qwen 在手机上判断是否本机回答、执行单项手机工具或交给云端。 |
| Qwen3-4B | 强制本机推理。可调用已启用的手机工具和账单查询，不会转到 MiniMax 或 Jev。天气、地图等工具本身仍可能联网。仅本机模式不运行云端专家流程。 |
| MiniMax-M4 | 直接使用原有云端流程，不经过 Qwen 路由。不会自动上传此前在本机处理的问答。 |

从首页或助手菜单进入「模型设置」，下载 [Qwen3-4B Q4_K_M](https://modelscope.cn/models/Qwen/Qwen3-4B-GGUF)。文件约 2.50 GB，建议预留至少 2.8 GB。下载时保持 App 在前台。暂停、网络中断或重启后可以续传。Node.js 将文件写入临时分片，核对长度及 SHA-256 后再重命名。模型放在应用的持久目录中，排除系统备份。卸载应用或清除应用数据后需要重新下载。

- 点「启动本地模型」加载模型。智能判断模式下每轮由 Qwen 在本机选择直接回答、调用一个已启用的手机工具，或交给 MiniMax。聊天气泡显示实际模型，执行记录显示路由。复杂分析、联网搜索、文档工具和专家协作建议走云端，分类可能有误。
- 点「停止本地模型」释放推理内存，保留文件。已手动固定为本机或智能判断的会话需要重新启动模型或手动改用 MiniMax。重启 App 会记住选择，之前已开启时在下次提问时重新加载。当前回答结束后可切换。
- 本机回答无需云端密钥。模型启动失败、路由无效、上下文超限或工具失败时不会静默重发给云端。手机操作仍需授权，天气、地图等服务本身可能需要联网。
- 混合模式会自动把选为云端的问题、最近云端问答、当前附件及匹配的已启用资料交给原有云端流程。先前本机处理的问答不加入云端历史。混合模式不保证所有信息仅在本机处理。
- 本地推理使用 [llama.rn](https://github.com/mybigday/llama.rn) 和 4096 token 上下文。iOS 优先 Metal，Android 默认使用 CPU。权重独立于安装包，更新模型或推理框架后应重新验证下载校验、冷启动、权限和路由。

## 当前能做什么

- 从「对话」进入历史或新建会话。支持流式、停止、重试、编辑后重新发送、Markdown、代码和表格。
- 用户要求记住内容时，模型可提出 save_note 请求。「任务」和对话中均能接受或拒绝。只读模式不提供写入工具。已批准的记忆可由模型按需检索。
- 「资源」管理知识、记忆、提示词和文本技能。手动添加的资料默认停用。可直接附到一次提问，或启用后由助手按需检索。支持文本导入、拍照、图片和 PDF 按页识别。一次导入至多 20 页，对每一页分别确认上传。OCR 默认复核前 30 个区块，分数低于 0.9 或没有有效评分时需要人工确认。可编辑或局部重识别。
- 本版用 SQLite 存储消息、执行记录、待审批内容、资料和 OCR 作业。退出后生成中的回答标为中断，重新打开可重试。已取得任务号的整页 OCR 可续查。关闭 App 后不保证继续运行。
- 暂未包含完整文档画布、所有领域流程、完整技能版本管理、后台自动化、媒体编辑、远程工具目录或跨设备同步。未集成账号、群聊、Mem0、外呼和语音对话。

## 对话工具

点「资源 → 工具箱」或「对话 → ＋ → 查看工具箱」查看当前可用工具。可直接提问，也可以点选工具填入指令。全部启用时标准模式共 46 项，只读模式 30 项。对话中的「执行记录」显示实际调用及部分结果。协作模式下子任务只可使用资料、会话文件和账单的只读工具。

### v0.2 手机工具和授权

在「资源 → 工具授权中心」按工具启用或关闭，查看手机工具调用记录、配置快捷指令，或跳转到系统设置。设置保存在本机。系统权限按需申请，开启工具后仍需逐次确认敏感操作。只读模式隐藏写入和跳转工具。通用助手的联网搜索、已指定城市的天气查询可以分别设置为免确认。

| 场景 | 工具 | 行为和限制 |
|---|---|---|
| 日历 | `calendar_create`、`calendar_search` | 按手机本地时间写入系统日历，需有可写日历。按日期范围和可选标题关键词查询，最多返回 20 项。 |
| 提醒 | `reminder_create`、`notification_send` | iOS 写入系统「提醒事项」，Android 通过系统闹钟调度本地通知，省电策略可能造成延迟。两端均支持立即或定时发送本地通知。 |
| 联系人和剪贴板 | `contacts_search`、`clipboard_read` | 按姓名查询最多 5 条联系人记录。点击允许后读取最多 1500 个字符的剪贴板文本。 |
| 定位和天气 | `location_current`、`weather_query` | 前台单次定位。天气由 [Open-Meteo](https://open-meteo.com/en/docs) 提供，可按城市查询未来 1 至 7 天。未指定城市时，确认后向天气服务发送保留两位小数的经纬度。 |
| 地图 | `map_search`、`map_navigate` | 使用定位与 iOS MapKit 或 Android Geocoder 查找周边地点，结果取决于设备的地图服务。导航通过 Apple 地图或 Google 地图链接请求路线。 |
| 照片 | `photo_search` | 在授权范围内按日期、截图、收藏查找。iOS 使用拍摄日期，Android 使用入库日期，收藏筛选需 Android 11 及以上。最多在本机展示 8 张缓存缩略图，仅将数量和状态返回模型。 |
| 二维码 | `qr_scan` | 拍照或选取相册图片后由本机 Node.js 解码，识别结果不会自动打开。 |
| 应用和快捷指令 | `open_app`、`shortcut_run` | 支持 HTTPS 链接和常用应用入口。先在授权中心登记 iOS 已有的[快捷指令名称](https://support.apple.com/guide/shortcuts/apd624386f42/ios)或 Android 的名称与固定链接。每次跳转需确认，系统接受跳转不代表目标操作已完成。 |

日程、联系人、定位、周边地点、剪贴板和二维码内容在发送给 MiniMax 前会再次展示，拒绝后不发送这些结果。已同意分享的内容可能出现在助手回复与本机会话中。

可在对话里说“明天上午九点提醒我拿快递”，或在「任务 → 新建提醒」手动设置，无需联网调用模型。任务页显示最近提交的提醒与通知，不同步之后在系统中的修改。iOS 提醒可在系统「提醒事项」中管理。

### 其他工具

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

iOS 在 ios 目录执行 `pod install`，打开 HAgentLocal.xcworkspace 选择自己的团队，也可在预构建前配置 APPLE_TEAM_ID。发布配置内含 JS 资源，可脱离 Metro。Android ARM64 测试包可在 android 目录执行 `./gradlew -I ../scripts/llama-android.gradle :app:assembleRelease -PreactNativeArchitectures=arm64-v8a`。生成项目的默认测试签名只用于本地开发。

开发环境使用 8087 端口，避免与原 App 冲突。

## 配置模型

在「模型设置 → 密钥与测试」逐项录入密钥。密钥通过 expo-secure-store 保存。手机联网直连 API，供应商可能计费。文件导入与页面预览留在本机，点击 OCR 会向 ModelBest 上传相应图像，云端专家分配将提问与最近六条云端消息发送给 TypeSafe。自动化测试只使用模拟请求。模型调用会将所选附件、调用结果和相关上下文发给 MiniMax。

在 Mac 上也可以通过 USB 配置本人的 iPhone。首次打开 App 等待本地运行环境就绪，保持应用在前台，在本目录运行以下命令。

```sh
node scripts/provision-ios.mjs iPhone
```

脚本只读取仓库根目录 .env 的 API_KEY、TYPESAFE_API_KEY、MODELBEST_API_KEY。使用运行中的手机生成的公钥逐项加密，再经 devicectl 复制密文到指定新应用容器。设备导入后清理密文。不要把 .env 放进移动工程。iPhone 重启进程后需重新生成和传输尚未导入的密文。Android 暂用设置页录入。

## 工程结构

- src/ 是 React Native 界面和数据访问层。Hermes 通过原生模块把命令发到同进程的 Node 工作线程，走本地双向套接字，无监听端口。
- agent/ 是独立 npm 工程。LangGraph 编排通用及领域模型与工具调用，AgentScope 负责协作，LangChain Core 组装模型输入。esbuild 将工作线程打包成 runtime.cjs。凭据只传给固定地址的网络适配器，不加入会话或提示词。
- modules/agent-runtime/ 启动运行时、连接消息通道及渲染文档页面。SQLite 由应用侧统一写入，避免依赖移动 Node 的 SQLite 编译选项。
- scripts/check-package.mjs 对本机生成的 .app 或 .apk 校验运行包，并扫描仓库配置中的已知明文密钥。
