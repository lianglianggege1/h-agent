import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { fileAction, workspace } from "../../src/workspace.ts";
import { wordDocument, chartCSV } from "../../src/export.ts";
import { pipeline } from "../../src/commands.ts";
import { mobileTools } from "../src/tools.ts";
import { transport } from "../src/transport.ts";

const registry = (host, readOnly = false) =>
  new Map(
    mobileTools(
      { keys: { chat: "fixture" }, readOnly },
      () => {},
      new AbortController().signal,
      host,
    ).map((t) => [t.name, t]),
  );
test("virtual workspace is scoped, versioned, approval protected and exportable", async () => {
  const steps = [];
  let allow = false;
  const tools = registry((name, payload) =>
    fileAction(
      steps,
      name,
      payload,
      (s) => steps.push(s),
      async () => allow,
    ),
  );
  const call = async (name, params) => tools.get(name).call(params);
  const path = "data/list.txt";
  assert.match(
    await call("write_file", { path: "../.env", content: "oops" }),
    /错误/,
  );
  assert.equal(steps.length, 0);
  await call("write_file", { path, content: "A\nB\nC\n" });
  assert.match(
    await call("write_file", { path, content: "overwrite" }),
    /错误/,
  );
  await call("edit_file", { path, oldString: "B", newString: "$&" });
  assert.equal(
    JSON.parse(await call("read_file", { path })).text,
    "A\n$&\nC\n",
  );
  assert.equal(workspace([]).files.size, 0);
  await call("move_file", { path, destination: "list.txt" });
  const fileMap = workspace(steps).files;
  assert.equal(fileMap.has(path), false);
  assert.equal(pipeline(fileMap, "cat list.txt | head -n 2 | sort"), "$&\nA");
  assert.match(pipeline(fileMap, "cat /etc/passwd"), /错误/);
  assert.match(pipeline(fileMap, "env"), /错误/);
  assert.match(pipeline(fileMap, "cat list.txt > x"), /错误/);
  await call("delete_file", { path: "list.txt" });
  assert.equal(workspace(steps).files.size, 1);
  allow = true;
  await call("delete_file", { path: "list.txt" });
  assert.equal(workspace(steps).files.size, 0);
  assert.equal(steps[0].file.content, "A\nB\nC\n");
  await call("generate_document", {
    title: "测试",
    format: "docx",
    markdown: "# 内容\nA&B",
  });
  const file = workspace(steps).files.get("测试.docx");
  const xml = strFromU8(
    unzipSync(wordDocument(file.content))["word/document.xml"],
  );
  assert.match(xml, /A&amp;B/);
  assert.match(xml, /内容/);
  assert.match(
    chartCSV({ title: "数量", rows: [{ label: "=1", value: 2 }] }),
    /"'=1",2/,
  );
});
test("search and media require approval and only the current session can query video", async (t) => {
  let requests = 0,
    allow = false;
  t.mock.method(transport, "send", async (url, opts) => {
    requests++;
    assert.equal(url, "https://api.minimaxi.com/v1/coding_plan/search");
    assert.deepEqual(JSON.parse(opts.body), { q: "SQLite" });
    return Response.json({
      base_resp: { status_code: 0 },
      organic: [
        { title: "测试", link: "https://example.org", snippet: "简介" },
      ],
    });
  });
  const tools = registry(async (action) => action === "confirm" && allow);
  for (const [name, args] of [
    ["web_search", { query: "SQLite" }],
    ["generateImage", { prompt: "测试" }],
    ["generate_video", { prompt: "测试" }],
    ["query_video_task", { taskId: "123" }],
  ]) {
    assert.match(await tools.get(name).call(args), /错误/);
  }
  assert.equal(requests, 0);
  allow = true;
  assert.match(
    await tools.get("web_search").call({ query: "SQLite" }),
    /https:\/\/example.org/,
  );
  assert.equal(requests, 1);
  const ro = registry(async () => true, true);
  for (const name of [
    "generateImage",
    "ocr_document",
    "generate_video",
    "delete_file",
    "edit_file",
    "write_file",
    "knowledge_save",
  ])
    assert.ok(!ro.has(name));
});

test("only general chat can skip repeated search prompts, and the opt-out remains effective", async (t) => {
  let sends = 0,
    asks = 0;
  t.mock.method(transport, "send", async () => {
    sends++;
    return Response.json({ organic: [] });
  });
  const call = (mode, autoSearch, name = "web_search") =>
    mobileTools(
      { keys: { chat: "test" }, mode, autoSearch, readOnly: false },
      () => {},
      new AbortController().signal,
      async (action) => {
        assert.equal(action, "confirm");
        asks++;
        return false;
      },
    )
      .find((t) => t.name === name)
      .call(name === "web_search" ? { query: "test" } : { prompt: "test" });
  await call("chat");
  await call("chat", true);
  assert.equal(asks, 0);
  await call("chat", false);
  await call("expert", true);
  await call("team", true);
  await call("chat", true, "generateImage");
  assert.equal(asks, 4);
  assert.equal(sends, 2);
});
test("ECharts tool validates series, supports legacy rows and isolates rendering from untrusted options", async () => {
  const { renderChart, renderInput } = await import("../src/charts.ts");
  const { parseChartBlock, pieAllowed } =
    await import("../../src/chartData.ts");
  const chart = {
    title: "趋势",
    rows: [
      { label: "一月", value: 10 },
      { label: "二月", value: 22 },
    ],
  };
  const actions = [];
  const tool = registry(async (name, payload) => {
    actions.push(payload);
    return "已显示";
  }).get("show_chart");
  assert.equal(await tool.call(chart), "已显示");
  assert.match(
    await tool.call({
      ...chart,
      type: "pie",
      rows: [{ label: "负", value: -1 }],
    }),
    /错误/,
  );
  assert.match(
    await tool.call({
      ...chart,
      additionalSeries: [{ name: "计划", values: [3] }],
    }),
    /错误/,
  );
  assert.equal(actions.length, 1);
  for (const type of ["line", "area", "bar", "pie"]) {
    const r = renderChart(
      renderInput.parse({ width: 305, chart: { ...chart, type } }),
    );
    assert.match(r.xml, /<svg /);
    assert.match(r.xml, /<path /);
    assert.doesNotMatch(r.xml, /<style|NaN|undefined/);
    if (type !== "pie") {
      assert.equal(r.positions.length, 2);
      assert.ok(r.positions[1] > r.positions[0]);
      assert.match(r.xml, /一月/);
    }
  }
  const raw = JSON.stringify({
    title: { text: "趋势" },
    xAxis: { data: ["一月", "二月"] },
    series: [
      { name: "去年", type: "line", data: [10, 22] },
      { name: "今年", type: "line", data: [23, 30] },
    ],
    graphic: { image: "https://example.org/x" },
  });
  const data = parseChartBlock(raw);
  assert.ok(!pieAllowed(data));
  assert.equal(data.additionalSeries[0].values[1], 30);
  assert.match(chartCSV(data), /"去年","今年"\r\n"一月",10,23/);
  assert.doesNotMatch(
    renderChart({ chart: data, width: 310 }).xml,
    /example.org/,
  );
  assert.equal(
    parseChartBlock('{"series":{"type":"scatter","data":[1]}}'),
    undefined,
  );
  assert.equal(parseChartBlock("alert(1)"), undefined);
});
