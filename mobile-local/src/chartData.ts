import type { Chart, ChartType } from "./workspace";
type Series = {
  type?: unknown;
  name?: unknown;
  data?: unknown;
  areaStyle?: unknown;
};
const name = (s: unknown, fallback: string) =>
  typeof s === "string" && s.trim() ? s.trim().slice(0, 120) : fallback;
const valid = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e100;
export function pieAllowed(chart: Chart) {
  return (
    !chart.additionalSeries?.length &&
    chart.rows.every((r) => r.value >= 0) &&
    chart.rows.some((r) => r.value > 0)
  );
}
// Extract data only. Do not pass arbitrary configuration or execute code fences.
export function parseChartBlock(text: string): Chart | undefined {
  if (text.length > 40000) return;
  try {
    const o = JSON.parse(text);
    const series: Series[] = Array.isArray(o.series) ? o.series : [o.series];
    const first = series[0];
    if (
      !first ||
      series.length > 4 ||
      !Array.isArray(first.data) ||
      !first.data.length ||
      first.data.length > 80
    )
      return;
    if (first.type !== "bar" && first.type !== "pie" && first.type !== "line")
      return;
    const type: ChartType =
      first.type === "line" && first.areaStyle ? "area" : first.type;
    const size = first.data.length;
    const x = Array.isArray(o.xAxis) ? o.xAxis[0] : o.xAxis;
    if (x?.data && (!Array.isArray(x.data) || x.data.length !== size)) return;
    const cols = series.map((s, i) => {
      if (
        s.type !== first.type ||
        !Array.isArray(s.data) ||
        s.data.length !== size
      )
        throw Error();
      return {
        name: name(s.name, "系列 " + (i + 1)),
        values: s.data.map((entry) => {
          const value = entry?.value ?? entry;
          if (!valid(value)) throw Error();
          return value;
        }),
      };
    });
    const data = first.data;
    const chart: Chart = {
      title: name(o.title?.text ?? o.title, "数据图表"),
      type,
      seriesName:
        name(first.name, series.length > 1 ? cols[0].name : "") || undefined,
      rows: cols[0].values.map((value, i) => {
        const label = x?.data?.[i] ?? data[i]?.name ?? i + 1;
        return {
          label: name(
            typeof label === "number" ? String(label) : label,
            String(i + 1),
          ),
          value,
        };
      }),
      additionalSeries: cols.slice(1),
    };
    if (type === "pie" && !pieAllowed(chart)) return;
    return chart;
  } catch {
    return;
  }
}
