import { sqlTool } from "../../shared/bills.ts";
import { sqlArgs, sqlHelp, bills } from "./bills/store.ts";
import { phoneTools, isPhone, type PhoneName } from "../../shared/phone.ts";
import { deviceSchema } from "./device.ts";
import { chartSpec, validateChart } from "./charts.ts";
import type { Tool } from "@agentscope-ai/agentscope/tool";
import { z } from "zod";
import { request, UserError, type Emit, type Keys } from "./models.ts";

export type Host = (
  action: string,
  payload: Record<string, unknown>,
) => Promise<unknown>;
const path = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine(
    (v) =>
      v
        .split("/")
        .every(
          (p) =>
            !!p && p !== "." && p !== ".." && !/[\\:*?"<>|\x00-\x1f]/.test(p),
        ),
    "只允许会话内相对路径",
  );
const short = z.string().trim().min(1).max(120);
const query = z.string().trim().min(1).max(300);
const body = z.string().min(1).max(40000);
const page = {
  offset: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(12000).optional(),
};
const empty = z.object({});
const withPath = z.object({ path });
const prompt = z.string().trim().min(1).max(1800);
const videoBase = "https://api.minimax.cn/v2";
const httpsUrl = z.string().url().startsWith("https://");
const responseSchema = z
  .object({ base_resp: z.object({ status_code: z.number() }).optional() })
  .passthrough();

export function mobileTools(
  input: {
    keys: Keys;
    readOnly: boolean;
    mode?: string;
    autoSearch?: boolean;
    disabled?: string[];
  },
  emit: Emit,
  signal: AbortSignal,
  host: Host,
) {
  const tools: Tool[] = [];
  let count = 0;
  function define<S extends z.ZodObject>(
    name: string,
    description: string,
    inputSchema: S,
    write = false,
    run: (args: z.infer<S>) => Promise<unknown> = (args) => host(name, args),
  ) {
    if ((write && input.readOnly) || input.disabled?.includes(name)) return;
    tools.push({
      name,
      description,
      inputSchema,
      async call(raw: unknown) {
        signal.throwIfAborted();
        if (++count > 14) return "已达到本轮工具上限，请停止调用。";
        emit({ type: "step", label: "调用 · " + name });
        try {
          const result = await run(inputSchema.parse(raw));
          signal.throwIfAborted();
          const text =
            typeof result === "string" ? result : JSON.stringify(result);
          if (!text) throw new UserError("工具未返回结果");
          emit({
            type: "report",
            label:
              name + " · " + (text.startsWith("错误") ? "未完成" : "返回结果"),
            text:
              isPhone(name) || name === sqlTool
                ? undefined
                : text.slice(0, 900),
          });
          return text.slice(0, 16000);
        } catch (err) {
          signal.throwIfAborted();
          const message =
            err instanceof UserError
              ? err.message
              : err instanceof z.ZodError
                ? "参数或接口返回格式不符"
                : "网络或手机操作失败";
          emit({ type: "step", label: name + " · " + message });
          return "错误：" + message + "。请向用户说明，不要重试。";
        }
      },
    });
  }
  if (!input.mode || input.mode === "chat" || input.mode === "team")
    define(sqlTool, sqlHelp, sqlArgs, false, async ({ sql }) =>
      bills().query(sql),
    );
  async function confirm(title: string, text: string) {
    if ((await host("confirm", { title, text })) !== true)
      throw new UserError("用户拒绝操作");
    signal.throwIfAborted();
  }
  async function api(url: string, data?: unknown) {
    const value = responseSchema.parse(
      await (
        await request("MiniMax", url, input.keys.chat, signal, data, 120000)
      ).json(),
    );
    if (value.error || value.base_resp?.status_code)
      throw new UserError(
        "MiniMax 未接受请求，请检查权限与额度（" +
          (value.base_resp?.status_code ?? "服务错误") +
          "）",
      );
    return value;
  }
  define(
    "web_search",
    "联网搜索，返回网页摘要和来源链接。仅发送必要的公开关键词，不要传递私人信息",
    z.object({ query, maxResults: z.number().int().min(1).max(10).optional() }),
    false,
    async ({ query, maxResults }) => {
      if (input.mode !== "chat" || input.autoSearch === false)
        await confirm("将关键词发送到 MiniMax 搜索？", query);
      emit({ type: "step", label: "联网搜索 · " + query });
      const result = await api(
        "https://api.minimaxi.com/v1/coding_plan/search",
        { q: query },
      );
      const data = z
        .array(
          z.object({
            title: z.string(),
            link: z.string(),
            snippet: z.string().optional(),
          }),
        )
        .parse(result.organic);
      return (
        data
          .filter((v) => /^https?:\/\//i.test(v.link))
          .slice(0, maxResults ?? 5)
          .map(
            (v) =>
              v.title + "\n" + v.link + "\n" + (v.snippet ?? "").slice(0, 800),
          )
          .join("\n\n") || "没有找到结果"
      );
    },
  );
  define(
    "execute_shell",
    "会话文件的只读文本管道，支持 pwd、ls、cat、head/tail -n、grep 关键词、sort、uniq、wc -l/-w/-m 和 |。不支持脚本、引号、重定向或系统命令",
    z.object({ command: z.string().min(1).max(400) }),
  );
  define("list_files", "列出当前会话的文件与大小", empty);
  define(
    "read_file",
    "分页读取会话文本文件。offset 从 0 开始，按字符计算",
    z.object({ path, ...page }),
  );
  define("grep_files", "在会话文件中查找文本", z.object({ query }));
  define(
    "write_file",
    "新建并交付会话文本文件，拒绝覆盖",
    z.object({ path, content: body }),
    true,
  );
  define(
    "edit_file",
    "替换会话文件中的唯一匹配，保留历史版本",
    z.object({ path, oldString: body, newString: z.string().max(40000) }),
    true,
  );
  define(
    "move_file",
    "重命名会话文件，拒绝覆盖",
    z.object({ path, destination: path }),
    true,
  );
  define(
    "delete_file",
    "经确认从本会话的当前文件列表移除，保留历史",
    withPath,
    true,
  );
  define(
    "send_file_to_chat",
    "把当前会话文件作为可导出的附件展示在本对话，不对外发送",
    withPath,
  );
  define(
    "generate_document",
    "根据正文生成并交付可导出的 Word、Markdown 或纯文本文档",
    z.object({
      title: short,
      markdown: body,
      format: z.enum(["docx", "md", "txt"]).optional(),
    }),
    true,
  );
  define(
    "list_document_inputs",
    "列出用户本次明确附加的文档或待识别页面",
    empty,
  );
  define(
    "parse_document",
    "提取本轮文本附件，按字符分页。图片请使用 ocr_document",
    z.object(page),
  );
  define(
    "read_session_document",
    "读取当前会话最近生成的文档，按字符分页",
    z.object(page),
  );
  define(
    "ocr_document",
    "经用户确认识别本轮附加的图片或 PDF 单页，返回文字和质量结果",
    empty,
    true,
  );
  define("review_ocr", "查看本轮所附页面的识别文字和低置信度区块", empty);
  define("knowledge_list", "列出已启用的本机知识条目及 ID", empty);
  define(
    "knowledge_search",
    "搜索已启用的知识，返回命中片段和来源 ID",
    z.object({ query }),
  );
  define(
    "knowledge_read",
    "用知识 ID 分页读取正文",
    z.object({ id: short, ...page }),
  );
  define(
    "knowledge_save",
    "经用户确认新增知识条目",
    z.object({ title: short, content: body }),
    true,
  );
  define(
    "memory_search",
    "按关键词回忆已启用的本地记忆，省略关键词列出记忆",
    z.object({ query: query.optional() }),
  );
  define("list_skills", "列出已启用的本地技能", empty);
  define(
    "read_skill",
    "按技能 ID 读取已启用的技能",
    z.object({ id: short, ...page }),
  );
  define(
    "get_chart_option_guide",
    "查看移动端图表参数与示例",
    empty,
    false,
    async () => ({
      type: "line",
      seriesName: "今年",
      additionalSeries: [{ name: "去年", values: [10, 13] }],
      title: "月度对比",
      unit: "件",
      rows: [
        { label: "一月", value: 12 },
        { label: "二月", value: 18 },
      ],
    }),
  );
  define(
    "show_chart",
    "在聊天内显示 Apache ECharts。对比用 bar，趋势用 line，面积用 area，占比用 pie（单组非负值）。rows 为第一组，其他系列使用等长 additionalSeries。支持导出 CSV。",
    chartSpec,
    false,
    async (data) => {
      const invalid = validateChart(data);
      if (invalid) return "错误：" + invalid;
      return host("show_chart", data);
    },
  );
  define("read_chat_chart", "读取当前会话最近绘制的图表及数据", empty);
  define(
    "generateImage",
    "用户确认后用 MiniMax image-01 文生图，交付到聊天",
    z.object({ prompt }),
    true,
    async ({ prompt }) => {
      await confirm("生成一张图片？可能产生费用", prompt);
      const result = await api("https://api.minimaxi.com/v1/image_generation", {
        model: "image-01",
        prompt,
        n: 1,
        response_format: "url",
        aspect_ratio: "1:1",
      });
      const url = z
        .object({ image_urls: z.array(httpsUrl).nonempty() })
        .parse(result.data).image_urls[0];
      return host("image", { url });
    },
  );
  define(
    "generate_video",
    "用户确认后提交 MiniMax-H3 文生视频，6 秒，768P，返回任务号",
    z.object({ prompt }),
    true,
    async ({ prompt }) => {
      await confirm("生成 6 秒 768P 视频？可能产生费用", prompt);
      const result = await api(videoBase + "/video_generation", {
        model: "MiniMax-H3",
        content: [{ type: "text", text: prompt }],
        duration: 6,
        resolution: "768P",
        ratio: "16:9",
      });
      return host("video", {
        taskId: z.string().min(1).parse(result.task_id),
        status: "已提交",
      });
    },
  );
  define("list_video_tasks", "列出当前会话的视频任务号与最近状态", empty);
  define(
    "query_video_task",
    "查询本会话中的视频任务并交付已完成的视频",
    z.object({ taskId: z.string().regex(/^[\w-]{1,150}$/) }),
    false,
    async ({ taskId }) => {
      if ((await host("ownsVideo", { taskId })) !== true)
        throw new UserError("本会话没有该任务");
      const result = await api(videoBase + "/query/video_generation/" + taskId);
      const task = z
        .object({
          status: short,
          content: z.object({ url: httpsUrl.nullish() }).nullish(),
        })
        .parse(result.task);
      return host("video", {
        taskId,
        status: task.status,
        url: task.content?.url,
      });
    },
  );
  for (const name of Object.keys(phoneTools) as PhoneName[]) {
    const [title, description, write] = phoneTools[name];
    define(name, title + "。" + description, deviceSchema[name], write);
  }
  return tools;
}
