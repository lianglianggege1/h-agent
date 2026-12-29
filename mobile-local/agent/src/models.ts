import { experts } from "../../shared/agents.ts";
import { transport } from "./transport.ts";
import { z } from "zod";
import {
  ChatModelBase,
  type ChatResponse,
} from "@agentscope-ai/agentscope/model";
import { getTextContent, type Msg } from "@agentscope-ai/agentscope/message";

export type Emit = (event: Record<string, unknown>) => void;
export const keys = z.object({
  chat: z.string().default(""),
  decision: z.string().default(""),
  ocr: z.string().default(""),
});
export type Keys = z.infer<typeof keys>;
export class UserError extends Error {}
// Explicit refusals and authorization failures must not be retried on another model.
export class RejectedRequest extends UserError {}
// Neither provider error pages nor echoed input should reach logs, SQLite or UI.
async function jevFailure(response: Response) {
  const { status, headers } = response;
  let body = "";
  const reader = response.body?.getReader();
  if (reader) {
    try {
      const decoder = new TextDecoder();
      while (body.length < 4096) {
        const { value, done } = await reader.read();
        if (done) break;
        body += decoder.decode(value.subarray(0, 4096 - body.length), {
          stream: true,
        });
      }
    } catch {
      /* Status and headers are enough to report a transport failure. */
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  if (
    status === 451 ||
    /not available in your region|unsupported (country|region)|region.*restricted/i.test(
      body,
    )
  )
    return "服务在当前网络地区不可用";
  if (
    headers.get("cf-mitigated") === "challenge" ||
    headers.get("content-type")?.includes("text/html") ||
    /cloudflare|<html/i.test(body)
  )
    return "网络网关返回拦截页，未确认密钥状态";
  if (
    /insufficient (balance|credits|funds)|billing|out of credits|credit balance|payment required|quota|spending limit|no credits/i.test(
      body,
    ) ||
    status === 402
  )
    return "服务提示额度或计费限制，请检查 TypeSafe 用量";
  if (
    status === 401 ||
    /(invalid|expired|revoked|missing|incorrect|unknown).{0,30}(api.?key|token|credential)|(api.?key|token).{0,20}(invalid|expired|revoked)/i.test(
      body,
    )
  )
    return "认证失败，请检查 TypeSafe 密钥";
  if (
    /(access|permission|allowed).{0,35}model|model.{0,40}(access|permission|allowed|enabled)/i.test(
      body,
    )
  )
    return "当前凭据无权访问该模型";
  if (status === 403)
    return "服务拒绝访问，请检查 TypeSafe 项目权限和网络访问策略";
  if (status === 429) return "请求频率过高，请稍后重试";
  if (status === 400 || status === 422) return "请检查决策模型名称和请求格式";
  return "决策服务暂不可用";
}
export async function request(
  service: string,
  url: string,
  key: string,
  signal: AbortSignal,
  body?: unknown,
  timeout = 60000,
  extra: Record<string, string> = {},
) {
  if (!key) throw new UserError("请先在设置中配置 " + service + " 密钥");
  const multipart = body instanceof FormData;
  const response = await transport.send(url, {
    headers: {
      Authorization: "Bearer " + key,
      ...(service === "TypeSafe Jev"
        ? { "User-Agent": "HAgentLocal/0.5.0", Accept: "application/json" }
        : {}),
      ...(!multipart && body ? { "Content-Type": "application/json" } : {}),
      ...extra,
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    body: multipart ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    const reason =
      service === "TypeSafe Jev" ? await jevFailure(response) : undefined;
    if (!reason) await response.body?.cancel();
    const Failure = [400, 401, 403, 422].includes(response.status)
      ? RejectedRequest
      : UserError;
    throw new Failure(
      service +
        " 请求失败（" +
        response.status +
        "）" +
        (reason
          ? "，" + reason
          : [401, 403].includes(response.status)
            ? "，请检查密钥和权限"
            : response.status === 429
              ? "，请稍后重试"
              : ""),
    );
  }
  return response;
}
export type Expert = keyof typeof experts;
export const expertIds = Object.keys(experts) as Expert[];
export function selectExperts(scores: Record<string, number>) {
  return expertIds.filter(
    (k) => Number.isFinite(scores[k]) && scores[k] >= 0.6 && scores[k] <= 1,
  );
}
export async function decide(
  text: string,
  key: string,
  signal: AbortSignal,
  routingContext: { role: string; text: string }[],
  timeout = 2000,
) {
  const questions = Object.fromEntries(
    expertIds.map((k) => [
      k,
      {
        type: "noul",
        instructions:
          experts[k][1] +
          " 该专家是否需要独立回答本轮请求？历史仅用于解释指代。不要仅凭关键词激活。",
      },
    ]),
  );
  const res = await request(
    "TypeSafe Jev",
    "https://api.typesafe.ai/v1/systemone",
    key,
    signal,
    {
      model: "jev-1.13.0",
      state: { request: text, routingContext },
      questions,
    },
    timeout,
  );
  const response = await res.json();
  if (
    Object.values(response.answers ?? {}).some(
      (a) => a && typeof a === "object" && ("refusal" in a || "refused" in a),
    )
  )
    throw new RejectedRequest("决策服务拒绝了本次路由");
  const { answers } = z
    .object({
      answers: z.record(
        z.string(),
        z.object({ noul: z.number().min(0).max(1) }),
      ),
    })
    .parse(response);
  if (
    Object.keys(answers).length !== expertIds.length ||
    !expertIds.every((k) => Object.hasOwn(answers, k))
  )
    throw new UserError("专家决策结果不匹配");
  return Object.fromEntries(expertIds.map((k) => [k, answers[k].noul]));
}
export async function* events(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const bytes of stream) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data && data !== "[DONE]") yield JSON.parse(data);
    }
  }
  if (buffer.startsWith("data:") && !buffer.includes("[DONE]"))
    yield JSON.parse(buffer.slice(5));
}

export const note = z.object({ text: z.string().trim().min(1).max(2000) });
// AgentScope stores calls and their results in the same assistant message.
// MiniMax's Messages endpoint expects the corresponding user blocks immediately after it.
function wireMessages(msgs: Msg[]) {
  const result: {
    role: "assistant" | "user";
    content: Record<string, unknown>[];
  }[] = [];
  for (const m of msgs) {
    if (m.role === "system") continue;
    const content: Record<string, unknown>[] = [];
    const results: Record<string, unknown>[] = [];
    for (const b of m.content) {
      if (b.type === "text" && b.text.trim())
        content.push({ type: "text", text: b.text });
      if (b.type === "tool_call")
        content.push({
          type: "tool_use",
          id: b.id,
          name: b.name,
          input: JSON.parse(b.input),
        });
      if (b.type === "tool_result")
        results.push({
          type: "tool_result",
          tool_use_id: b.id,
          content:
            typeof b.output === "string"
              ? b.output
              : b.output
                  .map((v) => (v.type === "text" ? v.text : ""))
                  .join("\n") || "完成",
          is_error: b.state !== "success",
        });
    }
    if (content.length) result.push({ role: m.role, content });
    if (results.length) result.push({ role: "user", content: results });
  }
  return result;
}
export class MiniMax extends ChatModelBase {
  key: string;
  signal: AbortSignal;
  sink: (text: string) => void;
  constructor(key: string, signal: AbortSignal, sink: (text: string) => void) {
    super({ modelName: "MiniMax-M4", stream: false, maxRetries: 0 });
    this.key = key;
    this.signal = signal;
    this.sink = sink;
  }
  _formatToolChoice(choice: unknown) {
    return choice;
  }
  _formatToolSchemas(
    tools: {
      function: { name: string; description: string; parameters: unknown };
    }[],
  ) {
    return tools.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));
  }
  async _callAPI(
    model: string,
    opts:
      | Parameters<ChatModelBase["call"]>[0]
      | {
          messages: unknown[];
          tools?: Parameters<MiniMax["_formatToolSchemas"]>[0];
        },
  ): Promise<ChatResponse> {
    const msgs = opts.messages as Msg[];
    const tools =
      "toolChoice" in opts && opts.toolChoice === "none"
        ? []
        : this._formatToolSchemas(opts.tools ?? []);
    const body = {
      model,
      max_tokens: 4096,
      stream: true,
      system: msgs
        .filter((m) => m.role === "system")
        .map((m) => getTextContent(m))
        .join("\n"),
      messages: wireMessages(msgs),
      ...(tools.length ? { tools } : {}),
    };
    const res = await request(
      "MiniMax",
      "https://api.minimaxi.com/anthropic/v1/messages",
      this.key,
      this.signal,
      body,
      150000,
      { "anthropic-version": "2023-06-01", "x-api-key": this.key },
    );
    if (!res.body) throw new UserError("模型没有返回数据");
    let text = "",
      done = false;
    const calls = new Map<number, { id: string; name: string; json: string }>();
    for await (const e of events(res.body)) {
      if (
        e.type === "error" &&
        [
          "authentication_error",
          "permission_error",
          "invalid_request_error",
        ].includes(e.error?.type)
      )
        throw new RejectedRequest("模型服务拒绝了本次请求");
      if (e.type === "error")
        throw new UserError("MiniMax 流式请求失败，请检查模型权限和余额");
      if (e.type === "message_stop") done = true;
      if (
        e.type === "content_block_start" &&
        e.content_block?.type === "tool_use"
      ) {
        const { id, name, input } = e.content_block;
        calls.set(e.index, {
          id,
          name,
          json: input && Object.keys(input).length ? JSON.stringify(input) : "",
        });
      }
      if (e.type !== "content_block_delta") continue;
      if (e.delta.type === "text_delta") {
        text += e.delta.text;
        this.sink(e.delta.text);
      }
      if (e.delta.type === "input_json_delta") {
        const call = calls.get(e.index);
        if (call) call.json += e.delta.partial_json;
      }
    }
    if (!done) throw new UserError("连接中断，回答尚未完成");
    const created_at = new Date().toISOString();
    const content: ChatResponse["content"] = [];
    if (text.trim())
      content.push({ type: "text", id: crypto.randomUUID(), created_at, text });
    for (const call of calls.values()) {
      if (
        !tools.some((t) => t.name === call.name) ||
        calls.size > 6 ||
        (call.name === "save_note" && calls.size > 1)
      )
        throw new UserError("未授权的工具请求已拦截");
      const input = JSON.parse(call.json || "{}");
      content.push({
        type: "tool_call",
        id: call.id || crypto.randomUUID(),
        created_at,
        name: call.name,
        state: "pending",
        input: JSON.stringify(input),
      });
    }
    if (!content.length) throw new UserError("模型没有返回可显示的文本");
    return {
      id: crypto.randomUUID(),
      type: "chat",
      createdAt: created_at,
      content,
    };
  }
}

// Jev scores a five-level ordinal scale. It is not the probability of being correct.
export async function scoreStyle(
  text: string,
  story: string,
  key: string,
  signal: AbortSignal,
) {
  const result = await request(
    "TypeSafe Jev",
    "https://api.typesafe.ai/v1/systemone",
    key,
    signal,
    {
      model: "jev-1.13.0",
      state: { request: text, story },
      questions: {
        style: {
          type: "score",
          instructions:
            "故事的语言、语气和叙事方式是否符合用户要求的文风？只评价风格。",
          criteria: [
            "明显相反",
            "少量匹配",
            "部分匹配",
            "大体匹配",
            "完全匹配",
          ],
        },
      },
    },
    2000,
  );
  return z
    .number()
    .min(0)
    .max(4)
    .parse((await result.json()).answers?.style?.score);
}
