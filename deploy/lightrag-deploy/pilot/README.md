# 救援结案与交接试点

本目录保留行动指南中的四份虚构原文、五道标准问题、来源映射和第一次检索对照。真实业务资料不要加入此目录或提交到 Git。

`corpus/` 原件对应私有 MinIO 对象，映射见 `sources.json`；`cases.json` 在检索前定义预期证据与关键词。`results/` 保存两种模式的原始检索、同模型回答、耗时和自动检查，结论见 [人工核对记录](results/ASSESSMENT.md)。自动规则不能判断所有业务含义，不能代替负责人复核。

## 隔离部署

现有 `9621` 实例保留个人上传资料。救援试点使用独立容器、端口 `9622`、工作目录和 `WORKSPACE=rescue_pilot`，PostgreSQL 仍复用原专用数据库。`.env.pilot` 需使用独立 API Key、登录密码和签名密钥；数据库及模型配置可复用 `.env`。该文件权限应为 `600`，不进入 Git。

在 `deploy/lightrag-deploy/` 执行：

```bash
docker compose -f docker-compose.pilot.yml up -d --wait
```

用 `.env.pilot` 的账号访问 `http://127.0.0.1:9622/webui/`。`9621` 和 `9622` 的登录凭据各自独立。业务工具只连接 `9622`；查询前核对 authenticated `/health` 中的工作区与四种存储绑定，防止误接个人资料工作区。

## 复跑样例

脚本仅依赖 Python 标准库。它会拒绝向非 `rescue_pilot` 工作区入库；已存在的文件按文件名跳过，不覆盖或删除资料。修改原文后应创建新版本文件并更新来源目录，而不是用此脚本静默替换。

```bash
python3 -m unittest discover -s deploy/lightrag-deploy/pilot/tests -v
python3 deploy/lightrag-deploy/pilot/evaluate.py \
  --env-file deploy/lightrag-deploy/.env.pilot --ingest --answers
```

评测脚本中的 `--answers` 会调用配置的聊天模型并产生相应费用。不加此参数只记录检索结果，答案检查不会被算作通过。两种模式共用问题、模型、提示词、原文证据格式和预算；图谱摘要保留作排查，不充当原文。

## 开启后端试点

业务工具默认关闭。需由操作者显式指定工作台用户 ID 和可共享的 Matrix 房间，不能从模型参数里传用户、房间或工作区。原件资源引用按 `sources.json` 配置，展示标题、版本与有效期，暂不生成匿名下载链接。

```bash
python3 deploy/lightrag-deploy/pilot/configure.py \
  --deployment-dir deploy/lightrag-deploy \
  --user-id YOUR_USER_ID --room-id '!YOUR_ROOM:matrix.local'
```

这会生成被 Git 忽略且权限为 `600` 的 `pilot/local/rescue-pilot.properties`，包含试点开关、服务凭据、用户与房间授权、四份来源目录。启动后端时加载该文件：

```bash
java -jar backend/target/backend-0.0.1-SNAPSHOT.jar \
  --spring.config.additional-location=file:deploy/lightrag-deploy/pilot/local/rescue-pilot.properties
```

关停试点可移除该额外配置，或设置 `rescue.knowledge.enabled=false` 并重启后端。个人 `knowledge_search` 保留原有行为。

首轮只用一个共享资料集；新增用户、房间或真实资料前需要重新确认资料集可见范围。实际业务资料改版、撤回、审批权限和实时状态仍按行动指南的后续阶段处理。


## 本机验证说明

本次实现分支为 `codex/lightrag-integration`，工作区在仓库的 `.worktrees/lightrag-integration/`。构建前确认 Maven 使用 Java 26；本机 JDK 路径为 `/opt/homebrew/opt/openjdk@26/libexec/openjdk.jdk/Contents/Home`，`~/.profile` 当前默认 Java 17，需在其后设置 `JAVA_HOME` 和 `PATH`。

后端真实接口联调临时关闭了团队同步、Nacos、外部 Agent、自动化和长期记忆后台任务，避免联调触发无关外部动作；测试结束后该临时后端不作为常驻部署。普通聊天与 Harness 实际回答、Manager 生产装配的真实模型检索答案保存在 `results/backend-live.json`，全部真实房间消息发送次数为零。

启用常规团队服务前仍需按现有项目说明配置 Matrix/Nacos 等依赖。用户本机 `.env` 中 Matrix 地址原为 `localhost:8008`；这台设备的 Matrix 服务在远端时，需改为对应可达地址。不要同时启动多个监听同一 Manager 账号的测试实例。


## 复用原生检索

后端直接调用 LightRAG 原生 `/query/data`。Mix 的关键词提取、图谱与向量召回、融合排序由 LightRAG 执行；h-agent 不另写图检索或重排算法。最终答案由当前 Agent 结合原文及对话上下文生成，保留权限与来源版本约束。

生产适配器默认只传 `query` 和配置的 `mode`，其余沿用原生服务默认值。需要与 WebUI 的参数对齐时，可在本地 Spring 配置设置：

```properties
rescue.knowledge.top-k=40
rescue.knowledge.chunk-top-k=20
rescue.knowledge.max-entity-tokens=6000
rescue.knowledge.max-relation-tokens=8000
rescue.knowledge.max-total-tokens=30000
rescue.knowledge.enable-rerank=true
```

这些值对应截图中的检索参数，仅作为可选配置示例；启用重排仍需 LightRAG 服务配置可用的重排模型。WebUI 的浏览器本地设置不会自动修改后端请求。

交给 h-agent 模型的证据预算单独由 `max-evidence-chunks`、`max-excerpt-chars`、`max-evidence-chars` 控制。按原生召回顺序保留获授权原文，来源核验后才进入 Agent 上下文。评测脚本仍显式固定第一轮对照参数，便于复现；不把对照的小样例预算当成生产原生默认值。
