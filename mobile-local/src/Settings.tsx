import { autoSearch, setAutoSearch } from "./storage";
import { useState, useEffect } from "react";
import { Alert, Text, TextInput, View, Switch } from "react-native";
import { Button, Sheet, s, c } from "./ui";
import { type Keys, credentials, saveCredentials, empty } from "./runtime";
export function Settings({
  version,
  close,
  refresh,
}: {
  version: string;
  close: () => void;
  refresh: () => void;
}) {
  const [automatic, toggle] = useState(autoSearch);
  const [values, set] = useState<Keys>(empty);
  const [ready, loaded] = useState(false);
  useEffect(() => {
    credentials()
      .then((k) => {
        set(k);
        loaded(true);
      })
      .catch(() => Alert.alert("无法读取设备凭据"));
  }, []);
  async function save() {
    try {
      await saveCredentials(values);
      refresh();
      close();
    } catch {
      Alert.alert("无法保存配置");
    }
  }
  return (
    <Sheet title="设置" close={close}>
      <View style={s.card}>
        <Text style={s.h}>本地运行环境</Text>
        <Text selectable style={s.sub}>
          {version} · SQLite
        </Text>
        <Text style={s.sub}>
          对话与文件保存在本机。提问时会向 MiniMax
          发送问题、最近对话和匹配的已启用资料。专家路由会向 TypeSafe
          发送本轮问题，指定文风的故事还会发送生成内容用于评分。OCR
          会上传选定页面至 ModelBest。媒体生成会在确认后把提示词发送给
          MiniMax，可能产生费用。
        </Text>
      </View>
      <View style={s.card}>
        <View style={s.spread}>
          <Text style={[s.h, s.grow]}>通用助手自动联网搜索</Text>
          <Switch
            accessibilityLabel="通用助手自动联网搜索"
            value={automatic}
            trackColor={{ true: c.accent }}
            onValueChange={(v) => {
              setAutoSearch(v);
              toggle(v);
            }}
          />
        </View>
        <Text style={s.sub}>
          开启后，通用助手可直接将搜索词发送给
          MiniMax，可能产生费用。关闭后每次搜索前会询问。此开关立即生效，其他助手仍需确认。
        </Text>
      </View>
      <Text style={s.h}>模型密钥</Text>
      {(
        [
          ["chat", "MiniMax-M4", "对话与工具"],
          ["decision", "TypeSafe · jev-1.13.0", "专家路由"],
          ["ocr", "ModelBest · MiniCPM-OCR", "识别与质量复核"],
        ] as const
      ).map(([k, title, label]) => (
        <View key={k} style={s.card}>
          <View style={s.spread}>
            <Text style={s.h}>{title}</Text>
            <Text style={s.small}>{label}</Text>
          </View>
          <TextInput
            placeholder="输入 API Key"
            placeholderTextColor={c.muted}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            style={s.field}
            value={values[k]}
            onChangeText={(v) => set({ ...values, [k]: v })}
          />
        </View>
      ))}
      <Text style={s.sub}>
        凭据存放在设备安全存储中。清空对应输入框并保存可移除密钥。使用模型可能产生费用。
      </Text>
      <Button primary disabled={!ready} onPress={save}>
        保存设置
      </Button>
    </Sheet>
  );
}
