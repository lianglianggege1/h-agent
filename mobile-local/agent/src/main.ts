import { billOperation, setBillPaths } from "./bills/store.ts";
import { billLabel, sqlTool } from "../../shared/bills.ts";
import { modelAsset } from "./download.ts";
import { decodeQR } from "./device.ts";
import { renderChart, renderInput } from "./charts.ts";
import { Socket } from "node:net";
import { createInterface } from "node:readline";
import { generateKeyPairSync, privateDecrypt } from "node:crypto";
import { z } from "zod";
import { input, ocr } from "./ocr.ts";
import { chat, runChat } from "./graph.ts";
import { mobileTools } from "./tools.ts";
import { keys, UserError, decide, selectExperts } from "./models.ts";

const channel = new Socket({
  fd: Number(process.argv[2]),
  readable: true,
  writable: true,
});
const running = new Map<string, AbortController>();
const pending = new Map<
  string,
  { id: string; answer: (value: unknown) => void }
>();
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const incoming = z.object({
  id: z.string().max(80),
  op: z.string(),
  args: z.unknown(),
});
async function receive(raw: string) {
  const { id, op, args } = incoming.parse(JSON.parse(raw));
  if (op === "hostResult") {
    const { token, value } = z
      .object({ token: z.string(), value: z.unknown() })
      .parse(args);
    const wait = pending.get(token);
    if (wait?.id === id) wait.answer(value);
    return;
  }
  if (op === "cancel") {
    running.get(id)?.abort();
    return;
  }
  if (running.has(id)) return;
  const control = new AbortController();
  running.set(id, control);
  const emit = (event: Record<string, unknown>) =>
    channel.write(JSON.stringify({ id, ...event }) + "\n");
  try {
    let data: unknown;
    if (op === "hello") {
      const paths = z
        .object({ document: z.string(), cache: z.string() })
        .safeParse(args);
      if (paths.success) setBillPaths(paths.data.document, paths.data.cache);
      data = {
        version: process.version,
        publicKey: pair.publicKey.export({ type: "spki", format: "pem" }),
      };
    } else if (op.startsWith("bill")) data = await billOperation(op, args);
    else if (op === "testDecision") {
      const key = z.string().trim().max(4096).parse(args);
      const start = Date.now();
      const scores = await decide(
        "如何排查 Java SSE 连接在 60 秒后断开？",
        key,
        control.signal,
        [],
        10000,
      );
      data = { elapsed: Date.now() - start, selected: selectExperts(scores) };
    } else if (op === "modelAsset") {
      const { dir, download } = z
        .object({ dir: z.string().endsWith("/Models"), download: z.boolean() })
        .parse(args);
      data = await modelAsset(dir, download, control.signal, (bytes) =>
        emit({ type: "download", bytes }),
      );
    } else if (op === "decodeQR") data = await decodeQR(args);
    else if (op === "chart") data = renderChart(renderInput.parse(args));
    else if (op === "tools") {
      const readOnly = z.boolean().parse(args);
      const catalog = mobileTools(
        { keys: keys.parse({}), readOnly },
        emit,
        control.signal,
        async () => false,
      ).map(({ name, description }) => ({
        name,
        description: name === sqlTool ? billLabel : description,
      }));
      if (!readOnly)
        catalog.push({
          name: "save_note",
          description: "用户批准后保存长期记忆",
        });
      data = catalog;
    } else if (op === "import") {
      const sealed = keys.parse(args);
      data = Object.fromEntries(
        Object.entries(sealed).map(([service, value]) => [
          service,
          value
            ? privateDecrypt(
                { key: pair.privateKey, oaepHash: "sha256" },
                Buffer.from(value, "base64"),
              ).toString()
            : "",
        ]),
      );
    } else if (op === "chat")
      await runChat(
        chat.parse(args),
        emit,
        control.signal,
        async (action, payload) => {
          control.signal.throwIfAborted();
          const token = crypto.randomUUID();
          const signal = AbortSignal.any([
            control.signal,
            AbortSignal.timeout(300000),
          ]);
          try {
            return await new Promise((resolve, reject) => {
              const stop = () => reject(new UserError("手机操作已取消或超时"));
              signal.addEventListener("abort", stop, { once: true });
              pending.set(token, {
                id,
                answer(value) {
                  signal.removeEventListener("abort", stop);
                  resolve(value);
                },
              });
              emit({ type: "host", token, action, payload });
            });
          } finally {
            pending.delete(token);
          }
        },
      );
    else if (op === "ocr")
      data = await ocr(input.parse(args), emit, control.signal);
    else throw new UserError("未知操作");
    emit({ type: "done", data });
  } catch (e) {
    const message = control.signal.aborted
      ? "已停止"
      : e instanceof UserError
        ? e.message
        : e instanceof z.ZodError
          ? "数据格式不符，请检查输入或服务响应"
          : op === "import"
            ? "配对已失效，请重新导入"
            : e instanceof Error && e.name === "TimeoutError"
              ? "请求超时"
              : "执行失败，请检查网络与模型配置";
    emit({ type: "error", message });
  } finally {
    running.delete(id);
  }
}
createInterface({ input: channel, crlfDelay: Infinity }).on("line", (line) => {
  void receive(line).catch(() => {});
});
