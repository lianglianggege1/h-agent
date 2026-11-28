# 本机部署

本机 Docker Desktop 运行 LightRAG v1.5.8（Linux ARM64），WebUI 地址为 http://127.0.0.1:9621/webui/ 。

数据库复用 `169.254.210.181:5432` 的 PostgreSQL 18.6，独立数据库 `h_agent_lightrag`、账号 `lightrag_app`，使用 pgvector 0.8.6 和 PostgreSQL 图谱表。聊天模型 MiniMax-M3，Embedding 为硅基流动 BAAI/bge-m3（1024 维）。数据库与模型连接配置参考远端已有 Mem0 服务。

登录账号是 `admin`，密码查看本目录 `.env` 的 `AUTH_ACCOUNTS`（冒号后的部分）。REST API 使用同一文件中的 `LIGHTRAG_API_KEY`。该文件权限为 600，已从 Git 排除；数据目录 `data/` 和验证结果 `verification/` 也不进入 Git。

在本目录执行：

```bash
docker compose ps
docker compose logs --tail=100 lightrag
docker compose stop
docker compose up -d
```

修改 `.env` 后执行 `docker compose up -d --force-recreate lightrag`。Docker Desktop 启动后容器按 `unless-stopped` 策略恢复；本机需要持续能访问远端数据库及模型服务。备份应包括远端 `h_agent_lightrag` 数据库、本地 `data/`，以及单独保管的 `.env`。

`verification/` 中两份 `smoke-*.txt` 是部署验证样本，保留在知识库中便于复核；可通过 WebUI 删除。

## 验证记录

2026-11-27：容器健康、管理员登录、JWT/API Key 鉴权通过；两份样本文档均为 Processed；mix 查询正确返回 V-023、R-091 和更换前轮轮胎，并包含两份来源引用。图谱节点 5 个，关系 3 条。原始结果保存在 `verification/`。

扫描 PDF 与图片上传已增加 hagentocr 解析插件，见 [OCR.md](OCR.md)。

## 救援试点

`9621` 为原实例，保持个人资料用途。救援业务工具连接独立的 `9622` 实例，工作区为 `rescue_pilot`；两者的登录凭据分别保存在 `.env` 与 `.env.pilot`。试点目录、样例结果及后端配置说明见 [pilot/README.md](pilot/README.md)。此前部署的 smoke 测试记录是首次部署时的快照；当前试点以四份正式练习材料及 `pilot/results/` 为准。
