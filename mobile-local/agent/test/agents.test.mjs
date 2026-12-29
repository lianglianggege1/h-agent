import { decide } from "../src/models.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { runChat, chat } from "../src/graph.ts";
import { transport } from "../src/transport.ts";
import { workflows } from "../src/workflows.ts";
const input = (mode, opts = {}) =>
  chat.parse({
    mode,
    keys: { chat: "test" },
    prompt: "",
    context: "",
    history: [],
    text: "测试用户请求",
    readOnly: false,
    ...opts,
  });
const signal = () => new AbortController().signal;
function stream(content) {
  const event =
    typeof content === "string"
      ? {
          type: "content_block_delta",
          delta: { type: "text_delta", text: content },
        }
      : {
          type: "content_block_start",
          index: 0,
          content_block: { type: "tool_use", id: "c1", ...content },
        };
  const frames = Array.isArray(content)
    ? content.map((call, index) => ({
        ...event,
        index,
        content_block: { type: "tool_use", id: "c" + index, ...call },
      }))
    : [event];
  return new Response(
    frames.map((e) => "data: " + JSON.stringify(e) + "\n\n").join("") +
      'data: {"type":"message_stop"}\n\n',
  );
}
test("AgentScope parent delegates on demand and waits, children have read-only tools, no Jev", async (t) => {
  const events = [];
  let calls = 0;
  t.mock.method(transport, "send", async (url, options) => {
    assert.ok(!url.includes("typesafe"));
    const body = JSON.parse(options.body);
    const names = body.tools?.map((t) => t.name) ?? [];
    const expected = names.includes("agent_spawn")
      ? "MEM_PARENT"
      : body.system.includes("任务规划师")
        ? "MEM_PLANNER"
        : "MEM_RESEARCH";
    assert.deepEqual(body.system.match(/MEM_[A-Z]+/g), [expected]);
    calls++;
    if (calls === 1) {
      assert.ok(names.includes("agent_spawn"));
      return stream([
        {
          name: "agent_spawn",
          input: { agent_id: "planner", task: "拆解", timeout_seconds: 600 },
        },
        {
          name: "agent_spawn",
          input: { agent_id: "researcher", task: "核对", timeout_seconds: 600 },
        },
      ]);
    }
    if (names.includes("agent_spawn")) {
      const wire = JSON.stringify(body.messages);
      assert.match(wire, /计划结果/);
      assert.match(wire, /调研结果/);
      return stream("父级汇总");
    }
    assert.ok(
      names.includes("read_file") &&
        !names.includes("write_file") &&
        !names.includes("save_note"),
    );
    return stream(body.system.includes("任务规划师") ? "计划结果" : "调研结果");
  });
  await runChat(
    input("team", {
      memory: "MEM_PARENT",
      branches: {
        planner: "MEM_PLANNER",
        researcher: "MEM_RESEARCH",
        reviewer: "MEM_REVIEW",
      },
    }),
    (e) => events.push(e),
    signal(),
  );
  assert.equal(calls, 4);
  assert.equal(events.filter((e) => e.work?.status === "done").length, 2);
  assert.deepEqual(
    events.filter((e) => e.type === "delta").map((e) => e.text),
    ["父级汇总"],
  );
});
test("simple AgentScope requests do not force delegation", async (t) => {
  let calls = 0;
  t.mock.method(transport, "send", async () => {
    calls++;
    return stream("直接回答");
  });
  await runChat(input("team"), () => {}, signal());
  assert.equal(calls, 1);
});
async function run(mode, results, extra = {}) {
  const events = [],
    calls = [];
  await workflows(
    input(mode, extra),
    async (...args) => {
      calls.push(args);
      const value = results.shift();
      if (value instanceof Error) throw value;
      assert.notEqual(value, undefined);
      return typeof value === "string" ? value : JSON.stringify(value);
    },
    false,
    (e) => events.push(e),
    signal(),
  );
  return {
    events,
    calls,
    text: events.at(-1).text,
    plan: events.findLast((e) => e.plan)?.plan,
  };
}
test("boolean fallback requests clarification on no match, preserves partial results if synthesis fails", async () => {
  const route = { medical: false, legal: false, technical: false };
  assert.match((await run("expert", [route])).text, /补充/);
  const result = await run("expert", [
    { ...route, legal: true, technical: true },
    "法律意见",
    Error(),
    Error(),
  ]);
  assert.match(result.text, /法律意见/);
  assert.match(result.text, /未完成的专家：技术专家/);
});
test("story collects missing inputs then edits for audience and loops until 0.8", async () => {
  const info = { topic: "测试", style: null, audience: null };
  assert.match((await run("story", [info])).text, /风格、受众/);
  const r = await run("story", [
    { ...info, style: "温暖", audience: "儿童" },
    "初稿",
    "受众稿",
    "版本一",
    { score: 0.79 },
    "版本二",
    { score: 0.8 },
  ]);
  assert.equal(r.text, "版本二");
  assert.equal(r.calls.length, 7);
});
test("rental checks identity before the towing and emergency workflow", async () => {
  const record = {
    name: "张",
    reference: "001",
    make: "X",
    model: "A",
    location: null,
  };
  assert.match((await run("rental", [record])).text, /当前位置/);
  const result = await run("rental", [
    { ...record, location: "地点" },
    "无需拖车",
    { medical: false, fire: true, police: false },
    "消防建议",
    "应急汇总",
    "结果",
  ]);
  assert.deepEqual(
    result.events
      .filter((e) => e.work?.status === "done")
      .map((e) => e.work.name),
    ["消防专家"],
  );
});
test("evening planner pairs by position", async () => {
  const r = await run("evening", [
    { items: ["甲", "乙", "丙"] },
    { items: ["一", "二", "三"] },
  ]);
  assert.match(r.text, /乙 · 《二》/);
});
test("draft, stale version, block, resume and skip completed plan steps", async () => {
  const proposal = {
    intent: "NEW",
    draft: true,
    goal: "分析",
    question: "",
    steps: ["A", "B"].map((id, i) => ({
      id,
      name: id,
      task: id,
      dependsOn: i ? ["A"] : [],
      reuse: false,
    })),
  };
  let { plan } = await run("plan", [proposal]);
  assert.equal(plan.state, "draft");
  assert.match(
    (await run("plan", [], { plan, text: "继续执行计划（版本 2）" })).text,
    /新版/,
  );
  ({ plan } = await run("plan", ["第一步", Error()], {
    plan,
    text: "开始执行",
  }));
  assert.equal(plan.state, "blocked");
  const result = await run("plan", ["完成", "交付"], { plan, text: "继续" });
  assert.equal(result.plan.state, "done");
  assert.equal(result.calls.length, 2);
  assert.match(result.calls[0][1], /第一步/);
});
test("demo bank uses cents, read only mode disallows withdrawals", async () => {
  const op = (op, usd) => ({ op, user: "user", usd });
  const r = await run("bank", [
    { operations: [op("create", 100), op("withdraw", 25.01)] },
  ]);
  assert.match(r.text, /74.99/);
  assert.match(
    (
      await run("bank", [{ operations: [op("withdraw", 25)] }], {
        readOnly: true,
      })
    ).text,
    /只读/,
  );
  assert.match(
    (await run("bank", [{ operations: [op("balance", 0)] }])).text,
    /74.99/,
  );
});
test("provider refusal and authentication errors cannot be retried on another provider", async (t) => {
  let count = 0;
  t.mock.method(transport, "send", async () => {
    count++;
    return count === 1
      ? new Response("", { status: 401 })
      : Response.json({ answers: { legal: { refusal: "no" } } });
  });
  for (const expected of [/401/, /拒绝/])
    await assert.rejects(
      runChat(
        input("expert", { keys: { chat: "test", decision: "test" } }),
        () => {},
        signal(),
      ),
      expected,
    );
  assert.equal(count, 2);
});
test("cloud cannot inherit local-only plan contents", async (t) => {
  t.mock.method(transport, "send", () =>
    assert.fail("sent a local plan to cloud"),
  );
  await assert.rejects(
    runChat(
      input("plan", {
        planLocal: true,
        plan: {
          goal: "secret",
          version: 1,
          state: "draft",
          steps: [{ id: "a", name: "a", task: "secret", status: "pending" }],
        },
      }),
      () => {},
      signal(),
    ),
    /仅本机/,
  );
});
test("Jev error details classify network, region and authentication without echoing credentials", async (t) => {
  const cases = [
    [403, "<html>blocked</html>", /网关/],
    [451, "not available in your region", /地区/],
    [403, "Invalid API key", /认证/],
    [403, "Insufficient credits", /额度/],
  ];
  const queue = [...cases];
  t.mock.method(transport, "send", async () => {
    const [status, message] = queue.shift();
    return new Response(message + " private-example-key", { status });
  });
  for (const [, , reason] of cases)
    await assert.rejects(
      decide("测试", "test", signal(), []),
      (e) =>
        reason.test(e.message) && !e.message.includes("private-example-key"),
    );
});
