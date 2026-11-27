# 救援业务知识试点

第一轮范围是行动指南的阶段 0–2：四份虚构资料、五道检索对照题，以及普通聊天、Harness 和团队 Manager 共用的只读 `search_rescue_knowledge`。真实案例试用、资料同步和业务授权系统不在本轮实现中。

## 入口与来源

- 普通聊天：动态 `KnowledgeToolProvider` 按可信用户上下文提供工具，沿用现有工具观测。
- Harness：`AgentScopeKnowledgeTools` 注册只读工具，协作者仍受声明、平台允许集合和父级限制共同约束。
- 团队 Manager：已授权试点使用独立的 Manager Agent、房间 SESSION 文件系统及会话状态。试点账号在其他房间也使用隔离上下文，但没有该房间的资料授权就不能检索。其他账号保留普通 Manager。

工具只收 `query`。用户、会话、工作区和房间来自服务端上下文与配置，模型不能指定。查询前核对用户白名单、房间共享授权、真实房间成员身份，并核对 LightRAG `/health` 的工作区及四种存储绑定。

`RescueKnowledge` 调用 `/query/data`，只把匹配来源目录且片段与 reference 相符的有限原文交给模型。实体和关系摘要不充当证据。返回标题、业务文档 ID、版本、有效期和私有 MinIO 资源引用；目前不生成匿名下载地址。当前流程版本按事故发生日解释，历史协调记录不能证明当前审批权。

## 团队边界

人类消息使用真实 Matrix sender 映射。可触发业务检索的 Worker 回报需匹配服务端已成功发送的委派记录（房间、任务、Worker、归属用户）；伪造 origin 元数据不会授予业务检索权限。无法确认的旧回报进入隔离且无检索权限的上下文，不读取已有授权会话的记忆。

委派记录目前保存在内存，有效期一小时，重启后需重新委派。普通 Manager 的文档续跑与普通 bot 对话保留原流程；该兼容路径无法获得业务工具授权。

试点 Manager 不加载共享 USER 记忆和个人知识工具，避免普通 Harness 保存的试点事实进入未授权房间。试点的跨房间分享和私聊不可用；进度仅显示工具状态，原文与内部推理不发布到进度事件。

## 开关与运行

默认关闭且默认没有授权用户、房间或来源。按 [试点配置说明](../../deploy/lightrag-deploy/pilot/README.md) 生成权限为 `600` 的本地配置，再启动后端。该文件包含独立试点 API Key，不提交 Git。

原 LightRAG 实例在 `9621`，试点在 `9622`、工作区 `rescue_pilot`。两个网页入口的登录凭据独立，现有个人上传资料继续保留在原实例。当前本机只允许回环地址访问。

查询结果的 `no_results` 表示缺少可引用证据；`unavailable` 表示超时、鉴权失败、工作区不匹配或响应格式错误。模型应分别说明证据缺口和暂时不可用，不能在故障时假称没有资料。每次健康检查和查询请求各自受配置超时控制，响应体上限 256 KiB，交给模型的原文总量受限。

## 已有结果与下一轮

[检索对照](../../deploy/lightrag-deploy/pilot/results/REPORT.md) 保存十份结果，[核对记录](../../deploy/lightrag-deploy/pilot/results/ASSESSMENT.md) 说明结论和限制。五题两种模式都找到关键证据，短语料里没有观察到 mix 的召回收益。不能以此替代更大真实语料上的评估。

[后端联调结果](../../deploy/lightrag-deploy/pilot/results/backend-live.json) 保存普通聊天与 Harness 的真实接口回答；真实房间只做成员身份读取验证，不发送测试消息。Manager 的消息归属、工具隔离及出站限制用自动测试验证。另有显式开启的 `RescueManagerLiveIT`，通过生产装配和真实模型/API 调用检索，Matrix 出站为会抛错的替身，防止测试向房间发消息。

下一轮需要交接负责人选择约二十道脱敏真实案例，确认标准答案、适用时间与权威来源，记录处理耗时。频繁改版或撤回后再实现同步发布和撤回流程；当前审批权限与实时订单状态应查询业务系统。


## 验证范围

首轮全量基线在当前环境存在既有失败：部分集成测试固定连接 `127.0.0.1:5432`，本机没有该数据库；还有历史断言与当前能力清单不一致。没有将这些错误归为本次功能修复。

更大范围回归排除原基线已失败的套件和 `*IT` 后，共 1267 项（其中 42 项跳过）无失败无错误；本次涉及的能力清单与协作者政策测试包含在该回归中。单独运行救援边界测试和显式开启的 Manager 实际模型测试，后者会产生模型调用费用。全量基线未被宣称为全部通过。

实际 Manager 问答曾暴露“接手交接被当成审批权”的错误。失败记录与最小关系约束见 [关系规则](../../deploy/lightrag-deploy/pilot/relation-rules.md)；普通接口正确引用来源不能替代对此类语义错误的检查。


## 判断与引用逐项对应

业务工具保留 LightRAG 原生 `reference_id` 和原文文件名，返回的每个证据片段都关联对应来源；独立 `references` 列表只包含实际交给 Agent 的获授权证据，重复片段不重复列源。回答要求在每个关键结论后标注 `[1]` 等编号，末尾用 `References` 列出文件名、标题、版本及适用日期。多次检索时先按业务文档、版本及文件名去重，再统一编号，避免不同响应的同号来源混用。没有证据的判断必须说明缺口，不能编造来源。


## 当前通用检索（用户范围调整后）

当前工具已更名为 `search_lightrag_knowledge`，检索范围是所连接 LightRAG 工作区中的全部上传文档，不限救援、不要求四份试点来源目录。配置中的 `sources` 仅补充标题、版本及资源引用，不再作为白名单。没有额外元数据时使用原始文件名作引用，不捏造版本、生效日期或下载地址。

本机当前连接 `http://127.0.0.1:9621`、`h_agent_lightrag`，使用该实例自己的 API Key；原 `9622/rescue_pilot` 与其样例仍保留作历史评测，不作为当前应用搜索范围。现有 `rescue.knowledge.*` 配置前缀和内部 Java 包名为兼容已生成配置保留，不代表主题限制；工具描述、问题参数及动态能力提示已改为通用文档知识检索。登录身份与工作区连接校验继续有效。


## Mem0 与工具显示修复（2026-11-27）

当前检索工具的提示以“通用知识库搜索”开头；前端进度卡对 `search_lightrag_knowledge` 及历史 `search_rescue_knowledge` 都显示“通用知识库搜索”。历史调用 ID 不改写。

Mem0 地址与 API Key 已通过远端实际鉴权验证。此前本机联调命令中的 `--memory.long-term.enabled=false` 覆盖了配置，导致工具无法取得 Mem0Gateway。现已移除该命令行覆盖，`application.yml` 使用 `${MEMORY_LONG_TERM_ENABLED:true}`，由 `.env` 开关控制。当前 `.env` 设为启用，服务包版本与 OpenAPI 指纹按远端实际实例更新（v2.0.19），真实凭据未提交。

启用后实际 `/api/memories` 暴露 PostgreSQL 空筛选参数类型错误。`LongTermMemoryRecordMapper` 对 nullable scope/agent/cursor 增加 VARCHAR/BIGINT 显式类型。`LongTermMemoryRecordMapperLiveIT` 使用实际只读数据库查询锁定该回归：修复前复现“could not determine data type of parameter $2”，修复后空过滤和有过滤均通过。显式运行命令：

```bash
mvn -pl backend -am test -Dtest=LongTermMemoryRecordMapperLiveIT   -Dmemory.mapper.live=true -Dsurefire.failIfNoSpecifiedTests=false
```

远端 Mem0 的写入、读取和向量检索已在独立诊断 scope 验证，并删除诊断记忆；没有重置远端容器或原有记忆。
