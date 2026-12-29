import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { initLlama, type LlamaContext } from "llama.rn";
import { modelFile, type LocalRequest } from "../shared/qwen";
import { native, rpc, cancel } from "./runtime";
import { db } from "./storage";

type Phase =
  | "checking"
  | "missing"
  | "downloading"
  | "checkingFile"
  | "stopped"
  | "standby"
  | "starting"
  | "running"
  | "stopping"
  | "failed";
type State = {
  phase: Phase;
  bytes: number;
  error: string;
  enabled: boolean;
  busy: boolean;
};
let context: LlamaContext | undefined;
let path = "";
const listeners = new Set<() => void>();
let state: State = {
  phase: "checking",
  bytes: 0,
  error: "",
  busy: false,
  enabled: !!db.getFirstSync<{ value: number }>(
    "SELECT value FROM preferences WHERE key='hybrid'",
  )?.value,
};
function update(next: Partial<State>) {
  state = { ...state, ...next };
  for (const notify of listeners) notify();
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
export const useQwen = () => useSyncExternalStore(subscribe, () => state);
function remember(v: boolean) {
  db.runSync(
    "INSERT OR REPLACE INTO preferences(key,value) VALUES('hybrid',?)",
    Number(v),
  );
  update({ enabled: v });
}
let paused = false;
export async function checkModel(download = false) {
  if (
    context ||
    state.busy ||
    (download && state.phase !== "missing") ||
    (!download && !["checking", "failed"].includes(state.phase))
  )
    return;
  paused = false;
  update({ phase: download ? "downloading" : "checking", error: "" });
  try {
    const dir = await native.modelDirectory();
    if (download && paused) {
      update({ phase: "missing" });
      return;
    }
    const asset = await rpc<{ path: string; ready: boolean; bytes: number }>(
      "modelAsset",
      { dir, download },
      "model-file",
      (e) => {
        if (e.bytes !== undefined)
          update({
            bytes: e.bytes,
            phase: e.bytes === modelFile.bytes ? "checkingFile" : "downloading",
          });
      },
    );
    path = asset.path;
    if (!download && !asset.ready && asset.bytes === modelFile.bytes) {
      update({ phase: "missing", bytes: asset.bytes });
      return await checkModel(true);
    }
    update({
      phase: asset.ready ? (state.enabled ? "standby" : "stopped") : "missing",
      bytes: asset.bytes,
    });
  } catch (err) {
    const error = paused
      ? ""
      : err instanceof Error
        ? err.message
        : "模型文件不可用";
    update({ phase: "failed", error });
    if (download) {
      await checkModel();
      update({ error });
    }
  }
}
export function pauseDownload() {
  paused = true;
  void cancel("model-file");
}
export async function startModel() {
  if (context) return;
  if (!["standby", "stopped"].includes(state.phase))
    throw Error("请在模型设置中下载并启动 Qwen3-4B");
  update({ phase: "starting", error: "" });
  try {
    context = await initLlama({
      model: path,
      n_ctx: 4096,
      n_batch: 256,
      n_ubatch: 128,
      n_parallel: 1,
      n_threads: 4,
      n_gpu_layers: Platform.OS === "ios" ? 99 : 0,
      use_mmap: true,
      use_mlock: false,
    });
    remember(true);
    update({ phase: "running" });
  } catch {
    const error = "模型启动失败，请释放内存后重试";
    update({ phase: state.enabled ? "standby" : "stopped", error });
    throw Error(error);
  }
}
export async function stopModel() {
  if (
    state.busy ||
    !state.enabled ||
    [
      "starting",
      "stopping",
      "downloading",
      "checkingFile",
      "checking",
    ].includes(state.phase)
  )
    return;
  update({ phase: "stopping", error: "" });
  try {
    await inflight?.catch(() => {});
    await context?.release();
    context = undefined;
    remember(false);
    update({ phase: state.bytes === modelFile.bytes ? "stopped" : "missing" });
  } catch {
    update({ phase: "running", error: "停止失败，请重试" });
  }
}
// Hold the model through the whole turn, including authorization dialogs and native tools.
let pending = "";
let cancelled = false;
let inflight: Promise<unknown> | undefined;
export function beginTurn(id: string) {
  if (pending || inflight || ["starting", "stopping"].includes(state.phase))
    throw Error("请等待模型切换完成");
  pending = id;
  cancelled = false;
  update({ busy: true });
}
export function finishTurn(id: string) {
  if (id !== pending) return;
  pending = "";
  update({ busy: false });
}
export function interrupt(id: string) {
  if (id === pending) {
    cancelled = true;
    void context?.stopCompletion().catch(() => {});
  }
  void cancel(id);
}
export async function inferLocal(
  id: string,
  request: LocalRequest,
  onText: (text: string) => void,
) {
  if (inflight) throw Error("本机推理尚未结束");
  try {
    inflight = generate(id, request, onText);
    return await inflight;
  } finally {
    inflight = undefined;
  }
}
async function generate(
  id: string,
  request: LocalRequest,
  onText: (text: string) => void,
) {
  const valid = () => pending === id && !cancelled && state.enabled;
  if (!valid()) throw Error("操作已停止");
  if (!context) await startModel();
  const ctx = context!;
  const { prompt, choices, limit, schema } = request;
  if (
    !valid() ||
    (await ctx.tokenize(prompt)).tokens.length + limit > 4080 ||
    !valid()
  )
    throw Error("本地输入过长或已取消");
  const answer = !choices && !schema;
  const result = await ctx.completion(
    {
      prompt,
      temperature: answer ? 0.3 : 0,
      n_predict: limit,
      stop: ["<|im_end|>", "<|endoftext|>", "<|im_start|>"],
      ...(choices
        ? {
            grammar:
              "root ::= " + choices.map((s) => JSON.stringify(s)).join(" | "),
          }
        : {}),
      ...(schema
        ? {
            response_format: {
              type: "json_schema" as const,
              json_schema: { strict: true, schema },
            },
          }
        : {}),
    },
    answer && !request.silent
      ? (e) => {
          if (valid() && e.token) onText(e.token);
        }
      : undefined,
  );
  if (!valid()) throw Error("操作已停止");
  return {
    text:
      result.text.trim() +
      (answer && result.stopped_limit ? "\n\n（已达到本机输出长度上限）" : ""),
  };
}
