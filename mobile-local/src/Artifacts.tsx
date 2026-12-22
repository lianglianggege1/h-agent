import { useState } from "react";
import { Alert, Image, Linking, Pressable, Text, View } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import * as Sharing from "expo-sharing";
import { FileText, Share2 } from "lucide-react-native";
import { Button, Sheet, Row, s, c } from "./ui";
import type { Chart, Step, LocalFile } from "./workspace";
import { chartCSV, wordDocument } from "./export";

async function share(file: LocalFile) {
  try {
    const dir = new Directory(Paths.cache, randomUUID());
    dir.create();
    const name = file.path.split("/").at(-1)!;
    if (!name || name === "." || name === ".." || /[\\/\x00-\x1f]/.test(name))
      throw Error();
    const out = new File(dir, name);
    out.write(
      /\.docx$/i.test(name) ? wordDocument(file.content) : file.content,
    );
    await Sharing.shareAsync(out.uri);
  } catch {
    Alert.alert("导出失败", "请检查文件名和手机存储空间。");
  }
}
function ChartView({ data }: { data: Chart }) {
  const [selected, select] = useState(-1);
  const max = Math.max(1e-12, ...data.rows.map((r) => Math.abs(r.value)));
  return (
    <View style={s.card}>
      <Text style={s.h}>{data.title}</Text>
      {data.rows.map(({ label, value }, i) => (
        <Pressable
          key={i}
          onPress={() => select(i === selected ? -1 : i)}
          style={{ gap: 4, paddingVertical: 5 }}
        >
          <View style={s.spread}>
            <Text style={[s.body, s.grow]}>{label}</Text>
            <Text style={s.h}>
              {value} {data.unit}
            </Text>
          </View>
          <View style={{ backgroundColor: c.edge, height: 9, borderRadius: 6 }}>
            <View
              style={{
                backgroundColor: value < 0 ? c.red : c.accent,
                opacity: selected < 0 || selected === i ? 1 : 0.35,
                height: 9,
                borderRadius: 6,
                width: `${(Math.abs(value) / max) * 100}%`,
              }}
            />
          </View>
          {i === selected && (
            <Text style={s.small}>
              绝对值为最大幅度的 {((Math.abs(value) / max) * 100).toFixed(1)}%
            </Text>
          )}
        </Pressable>
      ))}
      <Button
        icon={Share2}
        onPress={() =>
          void share({ path: "数据.csv", content: chartCSV(data) })
        }
      >
        导出数据
      </Button>
    </View>
  );
}
export function Artifacts({ steps }: { steps: Step[] }) {
  const [preview, set] = useState<LocalFile>();
  return (
    <>
      {steps.map(({ file, chart, media }, i) =>
        file ? (
          <View style={s.card} key={i}>
            <Row
              icon={FileText}
              label={file.path}
              detail={file.content.length + " 字符 · 轻触预览"}
              onPress={() => set(file)}
            />
            <Button icon={Share2} onPress={() => void share(file)}>
              导出文件
            </Button>
          </View>
        ) : chart ? (
          <ChartView key={i} data={chart} />
        ) : media ? (
          <View style={s.card} key={i}>
            {media.taskId ? (
              <Text selectable style={s.body}>
                视频 · {media.status}
                {"\n"}
                {media.taskId}
              </Text>
            ) : (
              <Image
                source={{ uri: media.url }}
                style={{ width: "100%", aspectRatio: 1, borderRadius: 12 }}
              />
            )}
            {media.url && (
              <Button
                onPress={() =>
                  void Linking.openURL(media.url!).catch(() =>
                    Alert.alert("链接不可用"),
                  )
                }
              >
                打开原始文件
              </Button>
            )}
          </View>
        ) : null,
      )}
      {preview && (
        <Sheet title={preview.path} close={() => set(undefined)}>
          <Button icon={Share2} onPress={() => void share(preview)}>
            导出文件
          </Button>
          <Text selectable style={s.body}>
            {preview.content}
          </Text>
        </Sheet>
      )}
    </>
  );
}
