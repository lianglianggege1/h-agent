import { requireNativeModule, NativeModule } from "expo";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { File, Paths } from "expo-file-system";

export type Keys = { chat: string; decision: string; ocr: string };
export type Event = {
  type: string;
  bytes?: number;
  work?: import("../shared/agents").Work;
  plan?: import("../shared/agents").Plan;
  model?: "cloud" | "local";
  label?: string;
  text?: string;
  job?: string;
  token?: string;
  action?: string;
  payload?: import("./workspace").ToolArgs;
};
export type Block = {
  text: string;
  score: number | null;
  approved: boolean;
  region?: number[];
};
export const empty: Keys = { chat: "", decision: "", ocr: "" };
export async function credentials(): Promise<Keys> {
  const result = { ...empty };
  for (const field of Object.keys(empty) as (keyof Keys)[])
    result[field] = (await SecureStore.getItemAsync("model." + field)) ?? "";
  return result;
}
export async function saveCredentials(keys: Keys) {
  for (const field of Object.keys(empty) as (keyof Keys)[]) {
    const value = keys[field].trim();
    if (value)
      await SecureStore.setItemAsync("model." + field, value, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    else await SecureStore.deleteItemAsync("model." + field);
  }
}
declare class Runtime extends NativeModule<{
  onMessage: (value: { line: string }) => void;
}> {
  start(): Promise<void>;
  billDirectory(): Promise<string>;
  modelDirectory(): Promise<string>;
  device(action: string, json: string): Promise<string>;
  post(line: string): Promise<void>;
  page(uri: string, index: number): Promise<{ path: string; count: number }>;
}
export const native = requireNativeModule<Runtime>("AgentRuntime");
type Ticket = {
  onEvent: (e: Event) => void;
  finish: (data: unknown) => void;
  fail: (e: Error) => void;
};
const active = new Map<string, Ticket>();
native.addListener("onMessage", ({ line }) => {
  const e = JSON.parse(line);
  if (e.type === "exit") {
    for (const entry of active.values())
      entry.fail(Error("Node 已退出，请重启应用"));
    return;
  }
  const entry = active.get(e.id);
  if (!entry) return;
  if (e.type === "done") entry.finish(e.data);
  else if (e.type === "error") entry.fail(Error(e.message));
  else entry.onEvent(e);
});
export function cancel(id: string) {
  if (active.has(id + "-ocr"))
    void native.post(JSON.stringify({ op: "cancel", id: id + "-ocr" }));
  return native.post(JSON.stringify({ op: "cancel", id }));
}
export function rpc<T>(
  op: string,
  args: unknown,
  id: string = Crypto.randomUUID(),
  onEvent: (event: Event) => void = () => {},
) {
  let timer: ReturnType<typeof setTimeout>;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(
      () => {
        void cancel(id).catch(() => {});
        reject(Error("运行超时，请重试"));
      },
      op === "hello" ? 20000 : op === "modelAsset" ? 7200000 : 600000,
    );
    active.set(id, {
      onEvent,
      finish: (data) => resolve(data as T),
      fail: reject,
    });
    native.post(JSON.stringify({ op, id, args })).catch(reject);
  }).finally(() => {
    clearTimeout(timer);
    active.delete(id);
  });
}
const sealed = new File(Paths.document, "model-sealed.json");
const publicFile = new File(Paths.document, "device-public.pem");
export async function start() {
  await native.start();
  const hello = await rpc<{ version: string; publicKey: string }>("hello", {
    document: await native.billDirectory().catch(() => undefined),
    cache: Paths.cache.uri,
  });
  if (!hello.version.startsWith("v24.")) throw Error("需要 Node.js 24");
  publicFile.write(hello.publicKey);
  return hello.version;
}
export async function importKeys() {
  if (!sealed.exists) return false;
  try {
    const config = await rpc<Keys>("import", JSON.parse(await sealed.text()));
    await saveCredentials(config);
    return true;
  } finally {
    sealed.delete();
  }
}
