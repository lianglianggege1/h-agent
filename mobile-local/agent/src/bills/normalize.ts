import { createHmac } from "node:crypto";
import type { BillSource } from "../../../shared/bills.ts";
import { UserError } from "../models.ts";

export function cents(raw: string) {
  const m = /^[+-]?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2})0*)?$/.exec(
    raw.normalize("NFKC").replace(/^¥\s*/, "").replace(/元$/, "").trim(),
  );
  if (!m) return null;
  const n =
    Number(m[1].replaceAll(",", "")) * 100 +
    Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(n) ? n : null;
}
function timestamp(s: string) {
  if (/^\d{5}(\.\d+)?$/.test(s))
    return new Date(Math.round((Number(s) - 25569) * 86400) * 1000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
  const m =
    /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
      s,
    );
  if (!m) return "";
  const [, y, mo, d, h = "0", mi = "0", sec = "0"] = m;
  const pad = (n: string) => n.padStart(2, "0");
  const iso =
    y +
    "-" +
    pad(mo) +
    "-" +
    pad(d) +
    "T" +
    pad(h) +
    ":" +
    pad(mi) +
    ":" +
    pad(sec);
  const date = new Date(iso + "Z");
  return Number.isFinite(+date) && date.toISOString().startsWith(iso)
    ? iso.replace("T", " ")
    : "";
}
function clean(value: string) {
  return value
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[邮箱]")
    .replace(/(?:\+?86[- ]?)?\d(?:[\s-]?\d){6,}[xX]?/g, "[号码]")
    .replace(
      /(姓名|收款人|付款人|收件人|联系人|微信号|账号)\s*:\s*[\p{L}\d_.@-]+/gu,
      "$1[隐藏]",
    )
    .slice(0, 512);
}
const normalized = (s: string) => s.normalize("NFKC").replace(/\s/g, "");
export function normalize(rows: string[][], secret: string) {
  const start = rows.findIndex(
    (r) =>
      r.some((v) => normalized(v) === "交易对方") &&
      r.some((v) => v.includes("金额")),
  );
  if (start < 0)
    throw new UserError("找不到交易表头，请使用微信或支付宝的个人对账文件。");
  const header = rows[start].map(normalized);
  const column = (...names: string[]) =>
    header.findIndex((v) => names.includes(v));
  const platform: BillSource =
    column("交易单号", "微信支付订单号", "当前状态") >= 0 ? "微信" : "支付宝";
  const fields = {
    time: column("交易时间", "交易创建时间", "付款时间"),
    type: column("交易类型", "类型", "交易分类"),
    party: column("交易对方"),
    description: column("商品", "商品说明", "商品名称"),
    direction: column("收/支", "收支", "收支类型"),
    amount: column("金额", "金额(元)", "交易金额", "交易金额(元)"),
    method: column("支付方式", "收/付款方式", "付款方式"),
    status: column("当前状态", "交易状态"),
    id: column("交易单号", "交易订单号", "交易号", "微信支付订单号"),
    merchant: column("商户单号", "商家订单号", "商户订单号"),
    category: column("交易分类", "分类"),
    remark: column("备注"),
  };
  if (
    [
      fields.time,
      fields.amount,
      fields.direction,
      fields.status,
      fields.id,
    ].includes(-1)
  )
    throw new UserError("账单列不完整，请使用未经编辑的个人对账文件。");
  const hash = (s: string) =>
    s ? createHmac("sha256", secret).update(s).digest("hex").slice(0, 32) : "";
  const records = [];
  const invalidRows: number[] = [];
  const occurrences = new Map<string, number>();
  for (let i = start + 1; i < rows.length; i++) {
    const row = rows[i];
    if (
      !row.some((v) => v.trim()) ||
      /^[-=]{3,}|^(?:共计|合计|总计|收入共|支出共|不计收支共)/.test(
        row[0]?.trim(),
      )
    )
      continue;
    const get = (field: keyof typeof fields) => {
      const raw = (row[fields[field]] ?? "").trim();
      return raw === "/" || raw === "-" ? "" : raw;
    };
    const time = timestamp(get("time"));
    const amount = cents(get("amount"));
    const dir = get("direction");
    if (
      !time ||
      amount === null ||
      ![
        "收入",
        "支出",
        "不计收支",
        "不计收入",
        "不计支出",
        "中性",
        "其他",
        "",
      ].includes(dir)
    ) {
      invalidRows.push(i + 1);
      continue;
    }
    const direction = dir === "收入" || dir === "支出" ? dir : "中性";
    const type = get("type"),
      party = get("party");
    // Person-to-person flows can contain arbitrary nicknames. Keep recognized merchant names searchable.
    const person =
      !!party &&
      (/转账|红包|亲属|个人收款|群收款|朋友|AA收款/.test(type) ||
        (/^[\p{Script=Han}*·]{2,4}$/u.test(party) &&
          !/超市|商店|咖啡|饭店|银行|麦当劳|肯德基|星巴克|美团|京东|淘宝|滴滴|拼多多|支付宝|财付通|微信|公司|便利店|电信|移动|联通/.test(
            party,
          )));
    const alias = "联系人_" + hash(party).slice(0, 10);
    const mask = (s: string) => clean(person ? s.replaceAll(party, alias) : s);
    const id = get("id"),
      order = get("merchant");
    const key = JSON.stringify([
      platform,
      id,
      direction,
      /退款|退货/.test(type),
      ...(!id || /退款|退货/.test(type)
        ? [time, amount, party, order, type, get("description")]
        : []),
    ]);
    // Keep distinct identical purchases when the export omits transaction IDs.
    const instance = id ? 0 : (occurrences.get(key) ?? 0);
    occurrences.set(key, instance + 1);
    records.push({
      dedup_key: hash(key + "#" + instance),
      platform,
      transaction_time: time,
      transaction_type: mask(type),
      counterparty: person ? alias : mask(party),
      description: mask(get("description")),
      direction,
      amount_cent: amount,
      payment_method: mask(get("method")),
      status: mask(get("status")),
      category: mask(get("category")),
      transaction_id: hash(id),
      merchant_order_id: hash(order),
      remark: mask(get("remark")),
    });
  }
  if (!records.length)
    throw new UserError("没有可导入的交易，请检查时间、收支和金额列。");
  return { platform, records, invalidRows };
}
export type Bill = ReturnType<typeof normalize>["records"][number];
