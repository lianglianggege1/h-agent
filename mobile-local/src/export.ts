import { strToU8, zipSync } from "fflate";
import type { Chart } from "./workspace";
const xml = (text: string) =>
  text
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
export function wordDocument(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => {
      const title = line.match(/^#{1,6}\s+/);
      const body = title ? line.slice(title[0].length) : line;
      return (
        "<w:p><w:r>" +
        (title ? '<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>' : "") +
        '<w:t xml:space="preserve">' +
        xml(body) +
        "</w:t></w:r></w:p>"
      );
    })
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    "word/document.xml": strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        lines +
        "</w:body></w:document>",
    ),
  });
}
export function chartCSV(chart: Chart) {
  const quote = (s: string) =>
    '"' + (/^\s*[=+@-]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"';
  const extra = chart.additionalSeries ?? [];
  const suffix = chart.unit ? " (" + chart.unit + ")" : "";
  return (
    "\uFEFF" +
    [
      [
        chart.title,
        chart.seriesName ? chart.seriesName + suffix : chart.unit || "数值",
        ...extra.map((s) => s.name + suffix),
      ]
        .map(quote)
        .join(","),
      ...chart.rows.map((r, i) =>
        [quote(r.label), r.value, ...extra.map((s) => s.values[i])].join(","),
      ),
    ].join("\r\n")
  );
}
