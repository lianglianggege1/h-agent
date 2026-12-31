import {
  ZipReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  type FileEntry,
} from "@zip.js/zip.js/index-native.js";
import { parse } from "csv-parse/sync";
import iconv from "iconv-lite";
import { SaxesParser } from "saxes";
import { UserError } from "../models.ts";

export const maxFileBytes = 25 * 1024 * 1024;
const maxExpanded = 64 * 1024 * 1024;
const maxRows = 60000;
const tooLarge = () => new UserError("账单太大，请缩短导出时间，分批导入。");

function csv(bytes: Uint8Array): string[][] {
  const buffer = Buffer.from(bytes);
  let text = buffer.toString("utf8");
  if (text.includes("\ufffd")) text = iconv.decode(buffer, "gb18030");
  const header = text
    .split(/\r?\n/)
    .find((line) => line.includes("交易对方") && line.includes("金额"));
  return parse(text, {
    bom: true,
    delimiter: header?.includes("\t") && !header.includes(",") ? "\t" : ",",
    relax_column_count: true,
    relax_quotes: true,
    trim: true,
    max_record_size: 65536,
    to: maxRows + 1,
  });
}

// Only read cached cell values. Workbook formulas and external links are never executed.
function xml(bytes: Uint8Array, shared: string[], stringsOnly: boolean) {
  const rows: string[][] = [];
  let row: string[] = [],
    col = 0,
    type = "",
    value = "",
    capture = false;
  const parser = new SaxesParser();
  parser.on("doctype", () => {
    throw new UserError("不支持该工作簿格式");
  });
  parser.on("opentag", (tag) => {
    const name = tag.name.split(":").pop();
    if (name === "row") {
      row = [];
      col = 0;
    }
    if (name === "c") {
      const ref = tag.attributes.r?.match(/^[A-Z]+/)?.[0];
      if (ref)
        col =
          Array.from(ref).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) -
          1;
      type = tag.attributes.t ?? "";
      value = "";
    }
    if (name === "si") value = "";
    if (name === "v" || name === "t") capture = true;
  });
  parser.on("text", (t) => {
    if (capture) value += t;
  });
  parser.on("closetag", (tag) => {
    const name = tag.name.split(":").pop();
    if (name === "v" || name === "t") capture = false;
    if (name === "si" && stringsOnly) shared.push(value);
    if (name === "c" && col < 128)
      row[col++] = type === "s" ? (shared[Number(value)] ?? "") : value;
    if (name === "row") {
      rows.push(row);
      if (rows.length > maxRows) throw tooLarge();
    }
  });
  parser.write(Buffer.from(bytes).toString("utf8")).close();
  return rows;
}

async function unpack(
  bytes: Uint8Array,
  password: string,
  nested = false,
): Promise<string[][]> {
  if (bytes[0] !== 80 || bytes[1] !== 75) return csv(bytes);
  const reader = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
  });
  try {
    const files: FileEntry[] = [];
    for await (const entry of reader.getEntriesGenerator()) {
      if (!entry.directory && !/(^|\/)(__MACOSX|\.)/.test(entry.filename))
        files.push(entry);
      if (files.length > 1000) throw tooLarge();
    }
    let remaining = maxExpanded;
    async function extract(file: FileEntry) {
      if (file.uncompressedSize > remaining) throw tooLarge();
      if (file.encrypted && !password) throw new UserError("需要解压密码");
      try {
        const result = await file.getData(new Uint8ArrayWriter(), {
          checkSignature: true,
          password: password || undefined,
          useWebWorkers: false,
        });
        remaining -= result.length;
        if (remaining < 0) throw tooLarge();
        return result;
      } catch (e) {
        if (e instanceof UserError) throw e;
        throw new UserError(
          file.encrypted
            ? "解压密码不正确或文件损坏"
            : "文件损坏，请重新导出。",
        );
      }
    }
    const worksheets = files.filter((f) =>
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(f.filename),
    );
    if (worksheets.length) {
      const strings = files.find((f) => f.filename === "xl/sharedStrings.xml");
      const shared: string[] = [];
      if (strings) xml(await extract(strings), shared, true);
      for (const file of worksheets) {
        const rows = xml(await extract(file), shared, false);
        if (rows.some((r) => r.some((c) => c.trim() === "交易对方")))
          return rows;
      }
      throw new UserError("未找到微信或支付宝账单工作表");
    }
    const exports = files.filter((f) => /\.(csv|xlsx)$/i.test(f.filename));
    if (nested || exports.length !== 1)
      throw new UserError("请选取包含一份 CSV 或 XLSX 账单的 ZIP 文件。");
    return unpack(await extract(exports[0]), password, true);
  } finally {
    await reader.close();
  }
}

export async function readRows(bytes: Uint8Array, password = "") {
  if (bytes.length > maxFileBytes) throw tooLarge();
  try {
    const rows = await unpack(bytes, password);
    if (rows.length > maxRows) throw tooLarge();
    return rows;
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("无法读取账单，请使用官方导出的 CSV、XLSX 或 ZIP。");
  }
}
