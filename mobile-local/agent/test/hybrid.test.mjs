import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { modelAsset } from "../src/download.ts";
import { runChat, chat } from "../src/graph.ts";
import { transport } from "../src/transport.ts";

const input = (overrides = {}) =>
  chat.parse({
    keys: {},
    backend: "auto",
    text: "你好",
    history: [],
    mode: "chat",
    clock: "2030-01-01T20:00",
    readOnly: false,
    context: "",
    prompt: "",
    ...overrides,
  });
const signal = () => new AbortController().signal;
test("local response works without a cloud key and never calls transport", async (t) => {
  let calls = 0;
  t.mock.method(transport, "send", () => {
    calls++;
    throw Error("network");
  });
  const events = [];
  await runChat(
    input(),
    (e) => events.push(e),
    signal(),
    async (action, payload) => {
      assert.equal(action, "qwen");
      assert.ok(!payload.keys);
      return { text: payload.choices ? "local" : "你好呀" };
    },
  );
  assert.equal(calls, 0);
  assert.equal(events.at(-1).text, "你好呀");
  assert.ok(events.some((e) => e.model === "local"));
});
test("a model-selected phone tool gets schema validation and a single call", async () => {
  const actions = [],
    events = [];
  await runChat(
    input({ text: "明天九点提醒我喝水" }),
    (e) => events.push(e),
    signal(),
    async (action, req) => {
      actions.push(action);
      if (req.choices) return { text: "reminder_create" };
      if (req.schema) {
        assert.ok(req.schema.properties.at);
        return {
          text: JSON.stringify({
            title: "喝水",
            at: "2030-01-03T09:00",
            path: "ignore",
          }),
        };
      }
      assert.deepEqual(req, { title: "喝水", at: "2030-01-02T09:00" });
      return { status: "提醒已添加" };
    },
  );
  assert.deepEqual(actions, ["qwen", "qwen", "reminder_create"]);
  assert.equal(events.at(-1).text, "提醒已添加");
});
test("disabled tools, read-only writes and invalid routes fail closed", async (t) => {
  let network = 0;
  t.mock.method(transport, "send", () => {
    network++;
    throw Error("network");
  });
  for (const [settings, route] of [
    [{ readOnly: true }, "reminder_create"],
    [{ disabled: ["clipboard_read"] }, "clipboard_read"],
    [{}, "invalid"],
    [{}, ""],
  ]) {
    await assert.rejects(
      runChat(
        input({ ...settings, keys: { chat: "fixture" } }),
        () => {},
        signal(),
        async (op, r) => {
          assert.equal(op, "qwen");
          assert.ok(!r.choices.includes(route));
          return { text: route };
        },
      ),
      /本机推理|无效路由/,
    );
  }
  assert.equal(network, 0);
});
test("cloud selected by Qwen preserves cloud turns only, even after stopping Qwen", async (t) => {
  const requests = [];
  t.mock.method(transport, "send", async (_, options) => {
    requests.push(options.body);
    return new Response(
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"云端回答"}}\n\ndata: {"type":"message_stop"}\n\n',
    );
  });
  let routes = 0;
  for (const hybrid of [true, false]) {
    await runChat(
      input({
        backend: hybrid ? "auto" : "cloud",
        keys: { chat: "fixture" },
        history: [
          { role: "user", content: "private-user", local: true },
          { role: "assistant", content: "private-answer", local: true },
          { role: "user", content: "public-user" },
          { role: "assistant", content: "public-answer" },
        ],
      }),
      () => {},
      signal(),
      async (op) => {
        assert.equal(op, "qwen");
        routes++;
        return { text: "cloud" };
      },
    );
  }
  assert.equal(routes, 1);
  assert.equal(requests.length, 2);
  for (const body of requests) {
    assert.doesNotMatch(body, /private-/);
    assert.match(body, /public-answer/);
  }
});
test("GGUF resumes at the saved offset, validates SHA-256, then skips all future downloads", async (t) => {
  const dir = await mkdtemp(tmpdir() + "/test-qwen-");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const raw = Buffer.from("GGUF-model-fixture");
  const spec = {
    bytes: raw.length,
    name: "test.gguf",
    sha256: createHash("sha256").update(raw).digest("hex"),
    url: "https://example.com/model",
  };
  const partial = dir + "/" + spec.name + ".part";
  await writeFile(partial, raw.subarray(0, 6));
  let calls = 0;
  async function open(_, offset) {
    calls++;
    assert.equal(offset, 6);
    return Object.assign(Readable.from([raw.subarray(offset)]), {
      statusCode: 206,
      headers: {
        "content-range": "bytes 6-" + (raw.length - 1) + "/" + raw.length,
      },
    });
  }
  for (const download of [true, false, true]) {
    const asset = await modelAsset(
      dir,
      download,
      signal(),
      () => {},
      spec,
      open,
    );
    assert.equal(asset.ready, true);
    assert.deepEqual(await readFile(asset.path), raw);
  }
  assert.equal(calls, 1);
  await rm(dir + "/" + spec.name);
  await writeFile(partial, Buffer.alloc(raw.length));
  await assert.rejects(
    modelAsset(dir, true, signal(), () => {}, spec, open),
    /校验失败/,
  );
  await assert.rejects(readFile(partial), { code: "ENOENT" });
});

test("pinned Qwen cannot select cloud even for programming or expert mode", async (t) => {
  let network = 0;
  t.mock.method(transport, "send", () => {
    network++;
    throw Error("network");
  });
  const events = [];
  const local = input({
    backend: "local",
    mode: "expert",
    text: "写一段 Python 代码",
    keys: { chat: "fixture", decision: "fixture" },
  });
  await runChat(
    local,
    (e) => events.push(e),
    signal(),
    async (action, payload) => {
      assert.equal(action, "qwen");
      if (payload.choices) {
        assert.ok(!payload.choices.includes("cloud"));
        assert.deepEqual(payload.choices, ["local"]);
        return { text: "local" };
      }
      if (payload.schema)
        return {
          text: JSON.stringify({
            technical: true,
            legal: false,
            medical: false,
          }),
        };
      return { text: "print(42)" };
    },
  );
  assert.equal(events.at(-1).text, "print(42)");
  await assert.rejects(
    runChat(
      local,
      () => {},
      signal(),
      async () => ({ text: "cloud" }),
    ),
    /无效路由/,
  );
  assert.equal(network, 0);
});
