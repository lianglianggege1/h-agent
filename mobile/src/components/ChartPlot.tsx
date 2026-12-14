import { useState } from 'react';
import { ScrollView, View, Text } from 'react-native';
import Svg, { Rect, Circle, Polyline, Line, Text as Label } from 'react-native-svg';
import type { Chart } from '../model';
import { s, c, Tap } from './ui';

const colors = [c.purple, c.mint, '#D07321', '#5088D8', '#BA478B'];
function point(raw: unknown, label: unknown) {
  const value = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
  const name = raw && typeof raw === 'object' && 'name' in raw ? raw.name : label;
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number)
    ? { value: number, name: String(name) }
    : null;
}
export function ChartPlot({ chart }: { chart: Chart }) {
  const [index, choose] = useState(0);
  const [selected, select] = useState<number>();
  const series = chart.option?.series;
  if (!Array.isArray(series)) return null;
  const line = series[index];
  if (
    !Array.isArray(line?.data) ||
    !line.data.length ||
    !['bar', 'line', 'pie'].includes(line.type ?? '')
  )
    return null;
  const points = line.data.map((raw, i) => point(raw, chart.option?.xAxis?.data?.[i] ?? i + 1));
  if (points.some((p) => !p)) return null;
  const data = points.filter((p) => !!p);
  const values = data.map((p) => p.value);
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const y = (v: number) => 12 + (135 * (max - v)) / (max - min || 1);
  const x = (i: number) => i * 64 + 32;
  const width = Math.max(252, data.length * 64);
  const active = selected === undefined ? undefined : data[selected];
  const total = values.reduce((a, b) => a + b, 0);
  const pie = line.type === 'pie';
  if (pie && (min < 0 || total <= 0)) return null;
  const offsets = [0];
  for (const value of values)
    offsets.push(offsets[offsets.length - 1] + (2 * Math.PI * 65 * value) / (total || 1));
  return (
    <View style={{ gap: 8 }}>
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
        {series.map((v, i) => (
          <Tap
            key={i}
            style={{ padding: 8, borderRadius: 10, backgroundColor: index === i ? c.pale : c.base }}
            onPress={() => {
              choose(i);
              select(undefined);
            }}
          >
            <Text style={s.note}>{v?.name || '系列 ' + (i + 1)}</Text>
          </Tap>
        ))}
      </ScrollView>
      <Text style={s.link}>{active ? active.name + ' · ' + active.value : '点按图表查看数值'}</Text>
      {pie ? (
        <Svg width="100%" height={180} viewBox="0 0 180 180">
          {data.map((p, i) => {
            const arc = (2 * Math.PI * 65 * p.value) / total;
            const offset = offsets[i];
            return (
              <Circle
                key={i}
                cx={90}
                cy={90}
                r={65}
                fill="none"
                stroke={colors[i % colors.length]}
                strokeWidth={selected === i ? 40 : 32}
                strokeDasharray={[arc, 2 * Math.PI * 65 - arc]}
                strokeDashoffset={-offset}
                onPress={() => select(i)}
              />
            );
          })}
        </Svg>
      ) : (
        <ScrollView horizontal>
          <Svg width={width} height={178}>
            <Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke={c.line} />
            {line.type === 'line' && (
              <Polyline
                points={data.map((p, i) => x(i) + ',' + y(p.value)).join(' ')}
                fill="none"
                stroke={c.purple}
                strokeWidth={2}
              />
            )}
            {data.map((p, i) =>
              line.type === 'line' ? (
                <Circle key={i} cx={x(i)} cy={y(p.value)} r={selected === i ? 6 : 4} fill={c.purple} />
              ) : (
                <Rect
                  key={i}
                  x={x(i) - 14}
                  y={Math.min(y(p.value), y(0))}
                  width={28}
                  height={Math.abs(y(p.value) - y(0))}
                  rx={4}
                  fill={selected === i ? c.mint : c.purple}
                />
              ),
            )}
            {data.map((p, i) => (
              <Label key={i} x={x(i)} y={168} fontSize={10} fill={c.muted} textAnchor="middle">
                {p.name.slice(0, 6)}
              </Label>
            ))}
            {data.map((p, i) => (
              <Rect
                key={i}
                x={i * 64}
                width={64}
                height={178}
                fill="transparent"
                onPress={() => select(i)}
              />
            ))}
          </Svg>
        </ScrollView>
      )}
    </View>
  );
}
