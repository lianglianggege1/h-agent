import { test } from "node:test";
import assert from "node:assert/strict";
import {
  phoneTools,
  parseTime,
  localTime,
  prepare,
  safeLink,
  mapLink,
} from "../../shared/phone.ts";
import { mobileTools } from "../src/tools.ts";
import { runChat, chat } from "../src/graph.ts";
import { transport } from "../src/transport.ts";

test("all 14 phone tools call the host with validated arguments and respect disabled and read-only modes", async () => {
  const samples = {
    calendar_create: {
      title: "开会",
      start: "2030-01-02T09:00",
      end: "2030-01-02T11:00",
    },
    calendar_search: { start: "2030-01-02T00:00", end: "2030-01-03T00:00" },
    reminder_create: { title: "买牛奶", at: "2030-01-02T08:00" },
    contacts_search: { query: "小王" },
    location_current: {},
    weather_query: { city: "深圳" },
    map_search: { query: "书店" },
    map_navigate: { destination: "公园" },
    clipboard_read: {},
    photo_search: { kind: "favorites" },
    notification_send: { title: "完成" },
    open_app: { url: "maps" },
    qr_scan: {},
    shortcut_run: { name: "出门" },
  };
  const calls = [],
    events = [];
  const tools = (readOnly, disabled = []) =>
    new Map(
      mobileTools(
        { keys: {}, readOnly, disabled },
        (e) => events.push(e),
        new AbortController().signal,
        async (op, args) => {
          calls.push([op, args]);
          return { text: "private-test-value" };
        },
      ).map((t) => [t.name, t]),
    );
  const all = tools(false),
    ro = tools(true),
    denied = tools(false, Object.keys(samples));
  assert.equal(Object.keys(phoneTools).length, 14);
  for (const [name, args] of Object.entries(samples)) {
    assert.equal(denied.has(name), false);
    assert.equal(ro.has(name), !phoneTools[name][2]);
    await all.get(name).call({ ...args, path: "not allowed" });
    assert.deepEqual(calls.at(-1), [name, args]);
  }
  assert.equal(JSON.stringify(events).includes("private-test-value"), false);
  assert.match(
    await tools(false).get("contacts_search").call({ query: "  " }),
    /错误/,
  );
  assert.match(
    await tools(false).get("weather_query").call({ days: 90 }),
    /错误/,
  );
  assert.equal(calls.length, 14);
});
test("phone date ranges, relative time context and deep link boundaries", () => {
  const start = "2030-01-02T09:00",
    end = "2030-01-02T10:00";
  assert.equal(localTime(new Date(parseTime(start))), start);
  assert.equal(
    prepare("calendar_search", { start, end }).end - parseTime(start),
    3600000,
  );
  assert.throws(() => parseTime("2030-02-30T10:00"));
  assert.throws(() => prepare("calendar_create", { start: end, end: start }));
  assert.throws(() =>
    prepare("reminder_create", { at: start }, parseTime(end)),
  );
  assert.equal(prepare("notification_send", {}, 1234).at, 1234);
  for (const value of [
    "file:///etc",
    "intent://test",
    "https://bad@site",
    "javascript://test",
    "data://hi",
    "content://hi",
    "tel://1",
    "https://test.com\nfoo",
  ])
    assert.equal(safeLink(value, true), false);
  assert.equal(safeLink("demo://go"), false);
  assert.equal(safeLink("demo://go", true), true);
  assert.equal(safeLink("https://example.com/a"), true);
  const link = mapLink("ios", { destination: "A&B", travel: "walk" });
  assert.ok(link.endsWith("A%26B&dirflg=w"));
});
test("an assistant cannot call a blocked device tool or save_note via generated arguments", async (t) => {
  let requests = 0;
  t.mock.method(transport, "send", async (_, options) => {
    const body = JSON.parse(options.body);
    requests++;
    assert.match(body.system, /2030-01-01T12:00/);
    const names = body.tools.map((t) => t.name);
    assert.ok(
      !names.includes("save_note") &&
        !names.includes("calendar_create") &&
        names.includes("reminder_create"),
    );
    return new Response(
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","name":"calendar_create","id":"1","input":{}}}\n\ndata: {"type":"message_stop"}\n\n',
    );
  });
  let reached = false;
  await assert.rejects(
    runChat(
      chat.parse({
        keys: { chat: "fixture" },
        clock: "2030-01-01T12:00",
        history: [],
        mode: "chat",
        text: "测试",
        prompt: "",
        context: "",
        readOnly: false,
        disabled: ["save_note", "calendar_create"],
      }),
      () => {},
      new AbortController().signal,
      async () => {
        reached = true;
      },
    ),
    /拦截/,
  );
  assert.equal(requests, 1);
  assert.equal(reached, false);
});
