import { ChartView } from "./ChartView";
import { parseChartBlock } from "./chartData";
import { useState } from "react";
import { Alert, Image, Linking, Text, View, Pressable } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import { randomUUID } from "expo-crypto";
import * as Sharing from "expo-sharing";
import { FileText, Share2 } from "lucide-react-native";
import { Button, Sheet, Row, s } from "./ui";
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
function chartCard(data: Chart, ready: boolean, key: number) {
  return (
    <ChartView
      key={key}
      data={data}
      ready={ready}
      download={() => void share({ path: "数据.csv", content: chartCSV(data) })}
    />
  );
}
export function inlineChart(text: string, ready: boolean, key: number) {
  const data = parseChartBlock(text);
  return data ? chartCard(data, ready, key) : undefined;
}
export function Artifacts({ steps, ready }: { steps: Step[]; ready: boolean }) {
  const [photo, showPhoto] = useState("");
  const [preview, set] = useState<LocalFile>();
  return (
    <>
      {steps.map(({ file, chart, media, photos }, i) =>
        photos ? (
          <View key={i} style={s.card}>
            <Text style={s.small}>仅本机 · 照片预览</Text>
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              {photos.map((n) => {
                const f = new File(Paths.cache, n);
                return f.exists ? (
                  <Pressable key={n} onPress={() => showPhoto(f.uri)}>
                    <Image
                      source={{ uri: f.uri }}
                      style={{ width: 82, height: 82, borderRadius: 10 }}
                    />
                  </Pressable>
                ) : (
                  <Text style={s.sub} key={n}>
                    预览已过期
                  </Text>
                );
              })}
            </View>
          </View>
        ) : file ? (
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
          chartCard(chart, ready, i)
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
      {!!photo && (
        <Sheet title="本地照片" close={() => showPhoto("")}>
          <Image
            source={{ uri: photo }}
            style={{ width: "100%", height: 420 }}
            resizeMode="contain"
          />
        </Sheet>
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
