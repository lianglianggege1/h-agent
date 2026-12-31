export const sqlTool = "local_sql_query";
export const billLabel =
  "用 SQL 查询本机微信、支付宝账单，按需统计或查看脱敏明细";
export type BillSource = "微信" | "支付宝";
export type BillSummary = {
  platform: BillSource;
  count: number;
  first: string;
  last: string;
};
export type BillPreview = {
  token: string;
  platform: BillSource;
  first: string;
  last: string;
  added: number;
  updated: number;
  duplicates: number;
  invalid: number;
  invalidRows: number[];
};
