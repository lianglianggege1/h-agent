import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { PNG } from "pngjs";
import { transport } from "../src/transport.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { publicEncrypt } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runChat, chat } from "../src/graph.ts";
import { selectExperts } from "../src/models.ts";
import { parseLayout } from "../src/ocr.ts";

test(
  "packaged node entry accepts duplex socket messages and encrypted import",
  { timeout: 12000 },
  async (t) => {
    const child = spawn(
      process.execPath,
      [
        "--jitless",
        "--require",
        fileURLToPath(new URL("./loopback.cjs", import.meta.url)),
        fileURLToPath(
          new URL(
            "../../modules/agent-runtime/ios/vendor/runtime.cjs",
            import.meta.url,
          ),
        ),
        "3",
      ],
      { stdio: ["ignore", "ignore", "pipe", "pipe"] },
    );
    t.after(() => child.kill());
    child.stderr.on("data", (chunk) =>
      console.error(chunk.toString().slice(-500)),
    );
    const channel = child.stdio[3];
    const lines = createInterface({ input: channel })[Symbol.asyncIterator]();
    async function rpc(op, args) {
      channel.write(JSON.stringify({ op, id: "test", args }) + "\n");
      const { value } = await lines.next();
      return JSON.parse(value);
    }
    const dir = await mkdtemp(tmpdir() + "/bill-runtime-");
    t.after(() => rm(dir, { recursive: true, force: true }));
    const root = pathToFileURL(dir).href;
    const { version, publicKey } = (
      await rpc("hello", { document: root, cache: root })
    ).data;
    const file = dir + "/demo.csv";
    await writeFile(
      file,
      "交易时间,交易类型,交易对方,收/支,金额(元),当前状态,交易单号\n2026-02-02 09:10:11,商户消费,瑞幸咖啡,支出,19.90,支付成功,9876543210",
    );
    const preview = await rpc("billPreview", {
      uri: pathToFileURL(file).href,
      password: "",
      key: "test".repeat(8),
    });
    assert.equal(preview.data?.added, 1);
    assert.deepEqual((await rpc("billSummary", {})).data, []);
    assert.equal(
      (await rpc("billCommit", preview.data.token)).data[0].count,
      1,
    );
    assert.deepEqual((await rpc("billClear", {})).data, []);
    assert.match(version, /^v24\./);
    const sealed = publicEncrypt(
      { key: publicKey, oaepHash: "sha256" },
      Buffer.from("fixture"),
    ).toString("base64");
    assert.equal((await rpc("import", { chat: sealed })).data.chat, "fixture");
    assert.equal((await rpc("chat", {})).type, "error");
    const rendered = await rpc("chart", {
      chart: { title: "图表", rows: [{ label: "一月", value: 21 }] },
      width: 312,
    });
    assert.match(rendered.data.xml, /<svg /);
    await verifyLocalQR(t, rpc);
    const catalog = (await rpc("tools", false)).data;
    assert.equal(catalog.length, 46);
    assert.equal((await rpc("tools", true)).data.length, 30);
    assert.equal(catalog.filter((t) => t.name === "save_note").length, 1);
    assert.ok(catalog.some((t) => t.name === "ocr_document"));
    assert.ok(
      !(await rpc("tools", true)).data.some((t) => t.name === "write_file"),
    );
    const seen = [await rpc("chat", { ...params, text: "roundtrip" })];
    let received = false;
    while (!["done", "error"].includes(seen.at(-1).type)) {
      const event = seen.at(-1);
      if (event.type === "host") {
        assert.equal(event.action, "write_file");
        assert.deepEqual(event.payload, {
          path: "测试.md",
          content: "本地响应",
        });
        received = true;
        channel.write(
          JSON.stringify({
            id: "test",
            op: "hostResult",
            args: { token: event.token, value: "phone-ok" },
          }) + "\n",
        );
      }
      seen.push(JSON.parse((await lines.next()).value));
    }
    assert.ok(received);
    assert.equal(seen.at(-1).type, "done");
    assert.equal(seen.find((e) => e.type === "delta")?.text, "本地响应");
  },
);
const params = chat.parse({
  mode: "chat",
  text: "测试",
  prompt: "",
  context: "",
  history: [],
  keys: { chat: "fixture", decision: "fixture" },
  readOnly: false,
});
function sse(frames) {
  const bytes = new TextEncoder().encode(
    [...frames, { type: "message_stop" }]
      .map((e) => "data: " + JSON.stringify(e) + "\r\n\r\n")
      .join(""),
  );
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 5)
          c.enqueue(bytes.slice(i, i + 5));
        c.close();
      },
    }),
  );
}
test("Jev threshold, parallel expert reports and split Chinese UTF-8", async (t) => {
  assert.deepEqual(selectExperts({ technical: 0.599, medical: 0.6 }), [
    "medical",
  ]);
  assert.deepEqual(selectExperts({ medical: 0.4, legal: 0.3 }), []);
  const seen = [];
  t.mock.method(transport, "send", async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.endsWith("systemone")) {
      assert.equal(body.state.request, "测试");
      return Response.json({
        answers: {
          technical: { noul: 0.88 },
          medical: { noul: 0.6 },
          legal: { noul: 0.2 },
        },
      });
    }
    assert.equal(body.model, "MiniMax-M4");
    return sse([
      {
        type: "content_block_delta",
        delta: { type: "text_delta", text: "模拟结果" },
      },
    ]);
  });
  await runChat(
    { ...params, mode: "expert" },
    (e) => seen.push(e),
    new AbortController().signal,
  );
  assert.equal(seen.filter((e) => e.work?.status === "done").length, 2);
  assert.deepEqual(
    seen.filter((e) => e.type === "delta").map((e) => e.text),
    ["模拟结果"],
  );
});
test("an external write requires a proposal and read-only runs reject it", async (t) => {
  const seen = [];
  t.mock.method(transport, "send", async () =>
    sse([
      {
        index: 0,
        type: "content_block_start",
        content_block: { type: "tool_use", name: "save_note", input: {} },
      },
      {
        index: 0,
        type: "content_block_delta",
        delta: { type: "input_json_delta", partial_json: '{"text":"买牛奶"}' },
      },
    ]),
  );
  await runChat(params, (e) => seen.push(e), new AbortController().signal);
  assert.equal(seen.at(-1).text, "买牛奶");
  assert.equal(seen.at(-1).type, "proposal");
  await assert.rejects(
    runChat(
      { ...params, readOnly: true },
      () => {},
      new AbortController().signal,
    ),
    /拦截/,
  );
});
test("OCR preserves image geometry and rejects rotation", () => {
  const page = {
    image_width: 100,
    image_height: 200,
    blocks: [{ bbox: [1, 1, 10, 20], content: "中文", status: "ok" }],
  };
  const png = { width: 200, height: 400 };
  assert.deepEqual(parseLayout(page, png)[0].region, [2, 2, 20, 40]);
  assert.throws(() =>
    parseLayout({ ...page, rotation: { applied: true } }, png),
  );
});
test("OCR sends multipart, polls the job and scores the actual block", async (t) => {
  const { PNG } = await import("pngjs");
  const fs = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { ocr, possibleOmission } = await import("../src/ocr.ts");
  const dir = await fs.mkdtemp(tmpdir() + "/h-agent-ocr-");
  const path = dir + "/page.png";
  const png = new PNG({ width: 80, height: 120 });
  png.data.fill(255);
  await fs.writeFile(path, PNG.sync.write(png));
  t.after(async () => {
    await fs.unlink(path);
    await fs.rmdir(dir);
  });
  const calls = [];
  t.mock.method(transport, "send", async (url, options) => {
    calls.push(url);
    if (url.endsWith("/files")) {
      assert.ok(options.body.get("file") instanceof Blob);
      return Response.json({ id: "file-1" });
    }
    if (url.endsWith("/jobs")) return Response.json({ id: "job-1" });
    if (url.endsWith("job-1"))
      return Response.json({
        status: "Success",
        pages: [
          {
            ocr: {
              image_width: 80,
              image_height: 120,
              blocks: [{ bbox: [0, 0, 80, 30], status: "ok", content: "签收" }],
            },
          },
        ],
      });
    assert.equal(JSON.parse(options.body).model, "MiniCPM-OCR-Jev");
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              results: [{ case_id: "0", verdict: "scored", prob_yes: 0.9 }],
            }),
          },
        },
      ],
    });
  });
  const data = await ocr(
    { path, key: "fixture" },
    () => {},
    new AbortController().signal,
  );
  assert.equal(calls.length, 4);
  assert.equal(data.blocks[0].approved, true);
  for (let i = 4 * 80 * 60; i < png.data.length; i += 4)
    png.data.fill(0, i, i + 3);
  assert.equal(possibleOmission(png, data.blocks), true);
});

test("AgentScope tools round trip through MiniMax with original ids, results and no hidden tools", async (t) => {
  const seen = [],
    requests = [];
  t.mock.method(transport, "send", async (url, opts) => {
    const b = JSON.parse(opts.body);
    requests.push(b);
    if (requests.length === 1)
      return sse([
        {
          type: "content_block_start",
          index: 0,
          content_block: {
            type: "tool_use",
            id: "toolu_12",
            name: "list_files",
            input: {},
          },
        },
        {
          type: "content_block_start",
          index: 1,
          content_block: {
            type: "tool_use",
            id: "toolu_13",
            name: "knowledge_list",
            input: {},
          },
        },
      ]);
    return sse([
      {
        type: "content_block_delta",
        delta: { type: "text_delta", text: "找到了。" },
      },
    ]);
  });
  await runChat(
    { ...params, readOnly: true },
    (e) => seen.push(e),
    new AbortController().signal,
    async (name) => (name === "list_files" ? "项目.md" : "成都"),
  );
  assert.equal(requests.length, 2);
  const names = requests[0].tools.map((t) => t.name);
  assert.ok(names.includes("list_files") && names.includes("web_search"));
  assert.ok(!names.includes("write_file") && !names.includes("save_note"));
  const [calls, results] = requests[1].messages.slice(-2);
  assert.equal(calls.role, "assistant");
  assert.equal(results.role, "user");
  assert.deepEqual(
    calls.content.map((x) => x.id),
    ["toolu_12", "toolu_13"],
  );
  assert.deepEqual(
    results.content.map((x) => [x.tool_use_id, x.content]),
    [
      ["toolu_12", "项目.md"],
      ["toolu_13", "成都"],
    ],
  );
  assert.equal(seen.at(-1).text, "找到了。");
});

async function verifyLocalQR(t, rpc) {
  const grid = `111111100101101111111
100000101101001000001
101110101100101011101
101110100101001011101
101110101000101011101
100000101001101000001
111111101010101111111
000000001111100000000
110100110110001110110
010100010111010111011
111111111000111000111
001101010000001101011
000101101101001110100
000000001011111001000
111111101110100110110
100000100000000110000
101110100110110110000
101110101010100111011
101110100111110111001
100000101000110010000
111111101101101111010`.split("\n");
  const dir = await mkdtemp(tmpdir() + "/agent-qr-");
  t.after(() => rm(dir, { recursive: true }));
  const img = new PNG({ width: 232, height: 232 });
  img.data.fill(255);
  for (let y = 0; y < 232; y++)
    for (let x = 0; x < 232; x++) {
      const pos = (y * 232 + x) * 4;
      if (grid[(y >> 3) - 4]?.[(x >> 3) - 4] === "1")
        img.data.fill(0, pos, pos + 3);
    }
  const path = dir + "/code.png";
  await writeFile(path, PNG.sync.write(img));
  assert.equal((await rpc("decodeQR", path)).data, "H Agent Local");
}
