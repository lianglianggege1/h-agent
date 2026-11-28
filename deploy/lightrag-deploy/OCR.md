# 扫描件上传与 OCR

LightRAG v1.5.8 的第三方 parser 插件 `hagentocr` 接入 ModelBest document-parse，使用与 h-agent 现有 `ModelBestDocumentClient` 相同的 MiniCPM-OCR-1.0 模型、文件上传和异步任务协议。此适配器直接调用同一云端 OCR 服务，不调用需要用户与会话上下文的 Java 文档任务，也不自动执行 Jev 复核。

仍在 http://127.0.0.1:9621/webui/ 上传文件。PDF 和 PNG/JPEG/TIFF/BMP/WebP 由插件处理，其他文件保留原有路由。PDF 逐页检查：正文少于 40 字符或含图片的页转换为 144 DPI PNG 后 OCR；其余页使用文字层。因此含装饰图片的普通 PDF 也可能触发 OCR 费用。识别正文保留页码标记，接回 LightRAG 自身的分块、向量和实体关系抽取、来源引用。

任一页 OCR 未完整返回、不可读或服务失败时，整份文档失败，保留原文件。每个成功页面的正文按图片内容、服务地址和模型缓存于 `data/rag_storage/ocr_cache/`，后续建图重试可复用。缓存包含原文，应随数据目录一起备份和保护。此版本保留文件级引用和正文页码，不提供点击到 OCR 原图区域的引用。

在部署目录的 `.env` 配置（密钥不入库）：

```dotenv
MODELBEST_API_KEY='填写现有 OCR 服务密钥'
CHAT_DOCUMENTS_MODELBEST_BASE_URL=https://api.modelbest.cn/v1
CHAT_DOCUMENTS_OCR_MODEL=MiniCPM-OCR-1.0
HAGENT_OCR_TIMEOUT=600
```

单文件上限 50 MiB，PDF/多帧图像上限 200 页，全文上限 200 万字符。云端服务接收待 OCR 的页面图片。文件上传成功后须等待 Processed，才能确认图谱处理完成。

构建和启动：

```bash
docker compose build lightrag
docker compose up -d --wait
docker compose logs --tail=100 lightrag
```

测试（在仓库根目录）：

```bash
docker run --rm --entrypoint python \
  -v "$PWD/deploy/lightrag-deploy/ocr-plugin/tests:/tests:ro" \
  hagent/lightrag-ocr:v1.5.8-1 -m unittest discover -s /tests -v
```

插件通过 `lightrag.parsers` entry point 注册，无需修改上游源码。升级上游后需重新验证 parser 契约和上传能力。回退时将 Compose 镜像恢复为 `ghcr.io/hkuds/lightrag:v1.5.8`，删除 `build` 和 `LIGHTRAG_PARSER` 配置后重建容器，保留数据和数据库。

## 本机验证记录

2026-11-27：原先报 `extracted no usable text` 的一页扫描证书，经 OCR 得到 188 字符，沿原生上传入口完成索引，状态为 Processed；mix 检索命中该文件来源。6 项自动化测试通过。识别结果未进行 Jev 复核，图谱事实仍需按原件核对。原文件备份与验证明细保存在实际部署目录的 `verification/ocr-repair/`（不进入 Git）。
