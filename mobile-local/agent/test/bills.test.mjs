import { transport } from "../src/transport.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import iconv from "iconv-lite";
import { zipSync, strToU8 } from "fflate";
import {
  ZipWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
} from "@zip.js/zip.js/index-native.js";
import { readRows } from "../src/bills/files.ts";
import { cents, normalize } from "../src/bills/normalize.ts";
import { BillStore, bills, setBillPaths } from "../src/bills/store.ts";
import { mobileTools } from "../src/tools.ts";
import { runChat, chat } from "../src/graph.ts";

const secret = "test-only-alias-key";
const wx = [
  ["微信支付账单明细"],
  [
    "交易时间",
    "交易类型",
    "交易对方",
    "商品",
    "收/支",
    "金额(元)",
    "支付方式",
    "当前状态",
    "交易单号",
    "商户单号",
    "备注",
  ],
  [
    "2026-02-13 13:10:09",
    "商户消费",
    "瑞幸咖啡",
    "冰美式",
    "支出",
    "¥12.30",
    "银行卡(1234)",
    "支付成功",
    "2026012176543210123456",
    "AB000001",
    "/",
  ],
  [
    "2026-02-13 23:10:09",
    "转账",
    "张三",
    "给张三",
    "支出",
    "0.11",
    "银行卡6222222222222222",
    "转账成功",
    "987654321",
    "/",
    "138 0000 0000 11010119900101123X",
  ],
  [
    "2026-02-13 23:10:09",
    "退款",
    "瑞幸咖啡",
    "冰美式",
    "收入",
    "12.30",
    "银行卡",
    "已退款",
    "2026012176543210123456",
    "AB000001",
    "/",
  ],
];
const ali =
  '支付宝交易记录明细列表\r\n交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,\r\n2026/2/12 9:01,餐饮美食,幸福餐厅,secret@example.com,"咖啡,面包",支出,"1,234.50",余额,交易成功,121234567890\t,aa123,/,\r\n';
test("Chinese exports: GB18030, CSV quoting, XLSX shared strings and Excel time", async () => {
  const rows = await readRows(iconv.encode(ali, "gb18030"));
  const a = normalize(rows, secret);
  assert.equal(a.platform, "支付宝");
  assert.equal(a.records[0].amount_cent, 123450);
  assert.equal(a.records[0].description, "咖啡,面包");
  assert.equal(a.records[0].transaction_time, "2026-02-12 09:01:00");
  assert.ok(!JSON.stringify(a).includes("secret@"));
  const sheet = wx
    .map(
      (row, i) =>
        "<row>" +
        row
          .map((v, j) => {
            const ref = String.fromCharCode(65 + j) + (i + 1);
            if (i === 2 && j === 0) return '<c r="A3"><v>46066.5</v></c>';
            if (i === 1 && j === 2) return '<c r="C2" t="s"><v>0</v></c>';
            return (
              '<c r="' + ref + '" t="inlineStr"><is><t>' + v + "</t></is></c>"
            );
          })
          .join("") +
        "</row>",
    )
    .join("");
  const bytes = zipSync({
    "xl/worksheets/sheet1.xml": strToU8(
      "<worksheet><sheetData>" + sheet + "</sheetData></worksheet>",
    ),
    "xl/sharedStrings.xml": strToU8("<sst><si><t>交易对方</t></si></sst>"),
  });
  const b = normalize(await readRows(bytes), secret);
  assert.equal(b.platform, "微信");
  assert.equal(b.records.length, 3);
  assert.equal(b.records[0].transaction_time, "2026-02-13 12:00:00");
});
test("password-protected exports: missing, wrong and correct password", async () => {
  for (const zipCrypto of [false, true]) {
    const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
    await zip.add("account.csv", new Uint8ArrayReader(Buffer.from(ali)), {
      password: "abc12",
      zipCrypto,
    });
    const packed = await zip.close();
    await assert.rejects(readRows(packed), /密码/);
    await assert.rejects(readRows(packed, "bad"), /密码/);
    assert.equal(
      normalize(await readRows(packed, "abc12"), secret).records.length,
      1,
    );
  }
});
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "bills-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test("preview, atomic commit, status update, refund and duplicate handling, exact cents and masking", () => {
  assert.equal(cents("￥0.29"), 29);
  assert.equal(cents("0.004"), null);
  assert.equal(cents("1,23"), null);
  assert.equal(cents("2.7"), 270);
  assert.throws(() => normalize([["invalid"]], secret));
  const parsed = normalize([...wx, wx[2], ["invalid"]], secret);
  for (const item of [
    "张三",
    "138 0000",
    "19900101",
    "20260121",
    "62222222",
    "AB000001",
  ])
    assert.ok(!JSON.stringify(parsed).includes(item), item);
  assert.match(parsed.records[1].counterparty, /联系人_/);
  const dir = mkdtempSync(join(tmpdir(), "bills-"));
  const path = join(dir, "bills.db");
  const store = new BillStore(path);
  try {
    const p = store.preview(parsed);
    assert.deepEqual([p.added, p.duplicates, p.invalid], [3, 1, 1]);
    assert.deepEqual(store.summary(), []);
    store.discard(p.token);
    assert.throws(() => store.commit(p.token));
    store.commit(store.preview(parsed).token);
    const dupe = store.preview(parsed);
    assert.equal(dupe.duplicates, 4);
    const next = structuredClone(wx);
    next[2][7] = "已全额退款";
    const update = store.preview(normalize(next, secret));
    assert.equal(update.updated, 1);
    store.commit(update.token);
    assert.equal(store.summary()[0].count, 3);
    const q = store.query(
      "WITH costs AS (SELECT * FROM bill_transactions WHERE direction='支出') SELECT yuan(SUM(amount_cent)) AS total, yuan(-1) AS cent FROM costs",
    );
    assert.equal(q.rows[0].total, "12.41");
    assert.equal(q.rows[0].cent, "-0.01");
    assert.equal(
      store.query(
        "select row_number() over(order by a.id) as n from bill_transactions a join bill_transactions b on a.id=b.id",
      ).rows[2].n,
      3,
    );
    for (const sql of [
      "DELETE FROM bill_transactions",
      "WITH x as (select 1) UPDATE bill_transactions SET status='bad'",
      "ATTACH DATABASE ':memory:' as t",
      "PRAGMA database_list",
      "SELECT name FROM sqlite_schema",
      "SELECT 1; DELETE FROM bill_transactions",
      "SELECT load_extension('x')",
    ])
      assert.throws(() => store.query(sql), sql);
    assert.ok(!readFileSync(path).includes("张三"));
    assert.equal(store.summary()[0].count, 3);
    assert.deepEqual(store.clear(), []);
  } finally {
    store.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("one SQL tool works in chat, team and on-device routes and keeps results out of step logs", async (t) => {
  const url = pathToFileURL(folder(t)).href;
  setBillPaths(url, url);
  const store = bills();
  store.commit(store.preview(normalize(wx, secret)).token);
  const events = [];
  const sql =
    "SELECT yuan(sum(amount_cent)) AS total FROM bill_transactions WHERE direction='支出'";
  const get = (mode, disabled = []) =>
    mobileTools(
      { mode, keys: {}, readOnly: true, disabled },
      (e) => events.push(e),
      new AbortController().signal,
      async () => assert.fail(),
    ).find((t) => t.name === "local_sql_query");
  for (const mode of ["chat", "team"]) {
    const tool = get(mode);
    assert.match(await tool.call({ database: "bills", sql }), /12.41/);
    assert.match(await tool.call({ database: "local", sql }), /错误/);
    assert.equal(get(mode, ["local_sql_query"]), undefined);
  }
  assert.ok(!JSON.stringify(events).includes("12.41"));
  assert.equal(get("plan"), undefined);
  await runChat(
    chat.parse({
      keys: {},
      backend: "local",
      mode: "chat",
      text: "查一下账单",
      history: [],
      context: "",
      prompt: "",
      readOnly: true,
    }),
    (e) => events.push(e),
    new AbortController().signal,
    async (action, req) => {
      assert.equal(action, "qwen");
      if (req.choices) return { text: "local_sql_query" };
      if (req.schema) return { text: JSON.stringify({ sql }) };
      assert.match(req.prompt, /12.41/);
      return { text: "合计 12.41 元" };
    },
  );
  assert.match(events.at(-1).text, /12.41/);
  const total = store.query(sql).rows[0].total;
  for (const mode of ["chat", "team"]) {
    let calls = 0;
    const request = t.mock.method(transport, "send", async (url, options) => {
      const body = JSON.parse(options.body);
      const tool = body.tools.find((t) => t.name === "local_sql_query");
      assert.ok(tool);
      assert.match(tool.description, /bill_transactions/);
      assert.doesNotMatch(options.body, /138 0000|张三|2026012176543210123456/);
      const event =
        ++calls === 1
          ? {
              type: "content_block_start",
              index: 0,
              content_block: {
                type: "tool_use",
                id: "bill1",
                name: tool.name,
                input: { database: "bills", sql },
              },
            }
          : {
              type: "content_block_delta",
              delta: { type: "text_delta", text: "共计 " + total },
            };
      if (calls === 2) assert.ok(JSON.stringify(body.messages).includes(total));
      return new Response(
        "data: " +
          JSON.stringify(event) +
          "\n\ndata: " +
          JSON.stringify({ type: "message_stop" }) +
          "\n\n",
      );
    });
    const replies = [];
    await runChat(
      chat.parse({
        keys: { chat: "fixture" },
        mode,
        text: "查询账单支出",
        history: [],
        context: "",
        prompt: "",
        readOnly: false,
      }),
      (e) => replies.push(e),
      new AbortController().signal,
    );
    assert.equal(calls, 2);
    assert.ok(
      replies.some((e) => e.type === "delta" && e.text.includes(total)),
    );
    assert.ok(
      !replies.some((e) => e.type === "report" && e.text?.includes(total)),
    );
    request.mock.restore();
  }
  store.db.close();
});
