import { z } from "zod";
import { init, use, type EChartsCoreOption } from "echarts/core";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import { GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";

use([BarChart, LineChart, PieChart, GridComponent, SVGRenderer]);
const name = z.string().trim().min(1).max(120);
const number = z.number().finite().min(-1e100).max(1e100);
export const chartSpec = z.object({
  title: name,
  type: z.enum(["bar", "line", "area", "pie"]).optional(),
  unit: z.string().max(20).optional(),
  rows: z
    .array(z.object({ label: name, value: number }))
    .min(1)
    .max(80),
  seriesName: name.optional(),
  additionalSeries: z
    .array(z.object({ name, values: z.array(number).min(1).max(80) }))
    .max(3)
    .optional(),
});
export function validateChart(data: z.infer<typeof chartSpec>) {
  if (data.additionalSeries?.some((s) => s.values.length !== data.rows.length))
    return "附加系列必须与分类数量一致";
  if (
    data.type === "pie" &&
    (data.additionalSeries?.length ||
      data.rows.some((r) => r.value < 0) ||
      !data.rows.some((r) => r.value > 0))
  )
    return "饼图需要一组非负且总和为正的数据";
}
export const renderInput = z.object({
  chart: chartSpec,
  width: z.number().int().min(160).max(1800),
});
const colors = [
  "#008574",
  "#5961C7",
  "#D7842D",
  "#CC5577",
  "#408BC3",
  "#7A9944",
  "#9A62BF",
  "#467075",
];
const height = 220;
function tick(n: number) {
  if (n === 0) return "0";
  if (Math.abs(n) >= 1e12 || Math.abs(n) < 0.001) return n.toExponential(1);
  for (const [k, u] of [
    [1e8, "亿"],
    [1e4, "万"],
  ] as const)
    if (Math.abs(n) >= k) return Number((n / k).toPrecision(3)) + u;
  return String(Number(n.toPrecision(4)));
}
// All visual options are supplied by the app. Never forward model-provided
// callbacks, remote resources, HTML, or arbitrary ECharts option objects.
export function renderChart({ chart, width }: z.infer<typeof renderInput>) {
  const invalid = validateChart(chart);
  if (invalid) throw Error(invalid);
  const instance = init(null, undefined, {
    renderer: "svg",
    ssr: true,
    width,
    height,
  });
  try {
    const { type = "bar", rows } = chart;
    const pie = type === "pie";
    const data = rows.map((r) => r.value);
    const option: EChartsCoreOption = {
      animation: false,
      color: colors,
      textStyle: { fontSize: 11 },
      series: [],
    };
    if (pie) {
      option.series = [
        {
          type: "pie",
          radius: ["55%", "86%"],
          center: ["50%", "50%"],
          clockwise: true,
          startAngle: 90,
          label: { show: false },
          itemStyle: { borderColor: "#fff", borderWidth: 2 },
          data: rows.map((r, i) => ({ name: String(i), value: r.value })),
        },
      ];
    } else {
      const series = [
        data,
        ...(chart.additionalSeries ?? []).map((s) => s.values),
      ];
      const spacing = rows.every((r) => Array.from(r.label).length <= 3)
        ? 38
        : 56;
      const gap = Math.ceil(
        rows.length / Math.max(2, Math.floor((width - 74) / spacing)),
      );
      Object.assign(option, {
        grid: {
          left: 55,
          right: 19,
          top: 16,
          bottom: 31,
          outerBoundsMode: "none",
        },
        xAxis: {
          type: "category",
          data: rows.map((r) => r.label),
          boundaryGap: true,
          axisTick: { show: false },
          axisLine: { lineStyle: { color: "#C8D8D5" } },
          axisLabel: {
            color: "#526D69",
            interval: gap - 1,
            formatter: (s: string) =>
              Array.from(s).length > 4
                ? Array.from(s).slice(0, 3).join("") + "…"
                : s,
          },
        },
        yAxis: {
          type: "value",
          splitNumber: 4,
          axisLabel: { color: "#526D69", formatter: tick },
          splitLine: { lineStyle: { color: "#E2EEEB" } },
        },
        series: series.map((values, i) =>
          type === "bar"
            ? {
                type: "bar",
                data: values,
                barMaxWidth: 35,
                itemStyle: { borderRadius: 3 },
              }
            : {
                type: "line",
                data: values,
                symbol: "circle",
                symbolSize: rows.length > 25 ? 3 : 6,
                lineStyle: { width: 2.5 },
                areaStyle:
                  type === "area"
                    ? { color: colors[i], opacity: 0.13 }
                    : undefined,
              },
        ),
      });
    }
    instance.setOption(option);
    // Native SVG uses presentation attributes, not browser CSS rules.
    const xml = instance
      .renderToSVGString()
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "")
      .replace(/ style="font-size:\d+px;font-family:[^"]*"/g, ' font-size="11"')
      .replace(/ (?:class|pointer-events|ecmeta_\w+)="[^"]*"/g, "");
    const positions = pie
      ? []
      : rows.map((_, i) => instance.convertToPixel({ xAxisIndex: 0 }, i));
    return { xml, height, colors, positions };
  } finally {
    instance.dispose();
  }
}
