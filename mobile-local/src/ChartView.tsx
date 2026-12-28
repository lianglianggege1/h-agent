import { useState, useEffect } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { Download, Table2, ChartNoAxesCombined } from "lucide-react-native";
import { Icon, Sheet, s, c } from "./ui";
import { rpc } from "./runtime";
import { pieAllowed } from "./chartData";
import type { Chart, ChartType } from "./workspace";

type Rendered = {
  xml: string;
  colors: string[];
  positions: number[];
  height: number;
};
const types: Record<ChartType, string> = {
  bar: "柱状",
  line: "折线",
  area: "面积",
  pie: "饼图",
};
export function ChartView({
  data,
  ready,
  download,
}: {
  data: Chart;
  ready: boolean;
  download: () => void;
}) {
  const [type, setType] = useState<ChartType>(data.type ?? "bar");
  const [width, resize] = useState(0);
  const [point, select] = useState(0);
  const [table, expand] = useState(false);
  const [result, setResult] = useState<{ payload: string; frame?: Rendered }>();
  const payload = JSON.stringify({ width, chart: { ...data, type } });
  const frame = result?.payload === payload ? result.frame : undefined;
  const failed = result?.payload === payload && !frame;
  useEffect(() => {
    if (!width || !ready) return;
    let alive = true;
    rpc<Rendered>("chart", JSON.parse(payload))
      .then((r) => {
        if (alive) setResult({ payload, frame: r });
      })
      .catch(() => {
        if (alive) setResult({ payload });
      });
    return () => {
      alive = false;
    };
  }, [payload, ready, width]);
  const rows = data.rows;
  const selected = rows[point] ?? rows[0];
  const pie = type === "pie";
  const total = rows.reduce((n, r) => n + r.value, 0);
  const series = [
    {
      name:
        data.seriesName ?? (data.additionalSeries?.length ? "系列 1" : "数值"),
      values: rows.map((r) => r.value),
    },
    ...(data.additionalSeries ?? []),
  ];
  const value = (v: number) => v.toLocaleString() + " " + (data.unit ?? "");
  const percent = (v: number) => ((v / total) * 100).toFixed(1) + "%";
  function pick(x: number, y: number) {
    if (!frame) return;
    if (pie) {
      const angle =
        (Math.atan2(x - width / 2, frame.height / 2 - y) / (2 * Math.PI) + 1) %
        1;
      let sum = 0;
      const i = rows.findIndex((r) => (sum += r.value) > angle * total);
      if (i >= 0) select(i);
    } else
      select(
        frame.positions.reduce(
          (best, p, i) =>
            Math.abs(x - p) < Math.abs(x - frame.positions[best]) ? i : best,
          0,
        ),
      );
  }
  const color = (i: number) =>
    frame ? frame.colors[i % frame.colors.length] : c.accent;
  return (
    <View style={[s.card, { padding: 13, gap: 12 }]}>
      <View style={s.spread}>
        <View style={s.grow}>
          <Text style={s.h}>{data.title}</Text>
          <Text style={s.sub}>
            {rows.length} 项{data.unit ? " · " + data.unit : ""}
          </Text>
        </View>
        <Icon icon={Download} label="导出 CSV" onPress={download} />
      </View>
      <View
        style={{
          flexDirection: "row",
          borderRadius: 12,
          backgroundColor: c.bg,
          padding: 3,
        }}
      >
        {(Object.keys(types) as ChartType[])
          .filter((t) => t !== "pie" || pieAllowed(data))
          .map((t) => (
            <Pressable
              key={t}
              accessibilityRole="button"
              accessibilityState={{ selected: type === t }}
              onPress={() => setType(t)}
              style={{
                flex: 1,
                paddingVertical: 9,
                borderRadius: 10,
                backgroundColor: type === t ? c.accent : "transparent",
              }}
            >
              <Text
                style={{
                  textAlign: "center",
                  fontWeight: "600",
                  color: type === t ? c.white : c.muted,
                  fontSize: 13,
                }}
              >
                {types[t]}
              </Text>
            </Pressable>
          ))}
      </View>
      <View
        onLayout={(e) => resize(Math.round(e.nativeEvent.layout.width))}
        style={{ minHeight: failed ? 0 : 220, justifyContent: "center" }}
      >
        {failed ? (
          <Text style={s.sub}>图形暂时不可用，请点下方查看数据。</Text>
        ) : frame ? (
          <Pressable
            accessibilityLabel="点选图表查看数值"
            onPress={(e) =>
              pick(e.nativeEvent.locationX, e.nativeEvent.locationY)
            }
          >
            <View pointerEvents="none">
              <SvgXml
                xml={frame.xml}
                height={frame.height}
                width={width}
                fallback={<Text>请展开数据表查看数值</Text>}
              />
              {pie ? (
                <View
                  style={{
                    position: "absolute",
                    alignSelf: "center",
                    alignItems: "center",
                    width: 102,
                    top: 87,
                  }}
                >
                  <Text numberOfLines={1} style={s.sub}>
                    {selected.label}
                  </Text>
                  <Text style={s.h}>{percent(selected.value)}</Text>
                </View>
              ) : (
                <View
                  style={{
                    position: "absolute",
                    top: 12,
                    bottom: 30,
                    left: frame.positions[point],
                    borderLeftWidth: 1,
                    borderColor: "#264B4660",
                    borderStyle: "dashed",
                  }}
                />
              )}
            </View>
          </Pressable>
        ) : (
          <ActivityIndicator color={c.accent} />
        )}
      </View>
      <View
        style={{ backgroundColor: c.bg, padding: 11, gap: 6, borderRadius: 12 }}
      >
        <Text style={s.small}>{selected.label}</Text>
        {series.map((col, i) => (
          <View key={i} style={s.spread}>
            <View style={[s.row, s.grow]}>
              <View
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 5,
                  backgroundColor: color(pie ? point : i),
                }}
              />
              <Text style={[s.sub, s.grow]}>{col.name}</Text>
            </View>
            <Text style={s.h}>{value(col.values[point] ?? col.values[0])}</Text>
          </View>
        ))}
      </View>
      <Pressable
        style={s.spread}
        onPress={() => expand(true)}
        accessibilityRole="button"
      >
        <View style={s.row}>
          <ChartNoAxesCombined size={16} color={c.muted} />
          <Text style={s.sub}>ECharts</Text>
        </View>
        <View style={s.row}>
          <Table2 size={16} color={c.accent} />
          <Text style={s.small}>查看数据</Text>
        </View>
      </Pressable>
      {table && (
        <Sheet title="图表数据" close={() => expand(false)}>
          <Text style={s.h}>{data.title}</Text>
          <Text style={s.sub}>
            {series.map((col) => col.name).join(" / ")} · 点选一行在图表中查看
          </Text>
          {rows.map((r, i) => (
            <Pressable
              style={[s.spread, { minHeight: 40 }]}
              key={i}
              onPress={() => {
                select(i);
                expand(false);
              }}
            >
              {pie && (
                <View
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 5,
                    backgroundColor: color(i),
                  }}
                />
              )}
              <Text style={[s.sub, s.grow, point === i && s.small]}>
                {r.label}
              </Text>
              <Text style={[s.sub, { flex: 1.5, textAlign: "right" }]}>
                {series.map((col) => value(col.values[i])).join(" / ")}
                {pie ? " · " + percent(r.value) : ""}
              </Text>
            </Pressable>
          ))}
        </Sheet>
      )}
    </View>
  );
}
