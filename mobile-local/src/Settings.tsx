import { ModelCard } from "./ModelCard";
import { autoSearch, setAutoSearch } from "./storage";
import { useState, useEffect } from "react";
import { Alert, Text, TextInput, View, Switch } from "react-native";
import { Button, Tabs, Sheet, s, c } from "./ui";
import { experts } from "../shared/agents";
import { rpc, type Keys, credentials, saveCredentials, empty } from "./runtime";
export function Settings({
  showKeys,
  version,
  close,
  refresh,
}: {
  showKeys: boolean;
  version: string;
  close: () => void;
  refresh: () => void;
}) {
  const [tab, setTab] = useState(showKeys ? 1 : 0);
  const [testing, test] = useState(false);
  const [decision, show] = useState("");
  async function checkDecision() {
    if (testing) return;
    test(true);
    show("");
    try {
      const result = await rpc<{
        elapsed: number;
        selected: (keyof typeof experts)[];
      }>("testDecision", values.decision.trim());
      show(
        "连接成功 · " +
          result.elapsed +
          " ms · " +
          (result.selected.map((k) => experts[k][0]).join("、") ||
            "未激活专家") +
          (result.elapsed > 2000 ? "。本次耗时超过常规路由的 2 秒限制。" : ""),
      );
    } catch (error) {
      show(error instanceof Error ? error.message : "连接测试未完成");
    } finally {
      test(false);
    }
  }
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
    <Sheet title="模型设置" close={close}>
      <Tabs
        labels={["模型", "密钥与测试", "数据使用"]}
        value={tab}
        select={setTab}
      />
      {tab === 0 && (
        <>
          <ModelCard />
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
        </>
      )}
      {tab === 1 && (
        <>
          <View style={s.card}>
            <View style={s.spread}>
              <Text style={s.h}>Jev 决策模型</Text>
              <Button
                disabled={!ready || testing || !values.decision.trim()}
                onPress={() => void checkDecision()}
              >
                {testing ? "正在测试…" : "测试连接"}
              </Button>
            </View>
            <Text style={s.sub}>
              使用下方密钥和固定的 Java SSE 示例测试专家路由，不附带聊天记录。
              {ready && !values.decision.trim()
                ? "请在下方填写 TypeSafe 密钥。"
                : ""}
            </Text>
            {!!decision && (
              <Text
                selectable
                style={[
                  s.sub,
                  { color: decision.startsWith("连接成功") ? c.accent : c.red },
                ]}
              >
                {decision}
              </Text>
            )}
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
                editable={k !== "decision" || !testing}
                onChangeText={(v) => {
                  if (k === "decision") show("");
                  set({ ...values, [k]: v });
                }}
              />
            </View>
          ))}
          <Text style={s.sub}>
            凭据存放在设备安全存储中。清空对应输入框并保存可移除密钥。使用模型可能产生费用。
          </Text>
          <Button primary disabled={!ready} onPress={save}>
            保存设置
          </Button>
        </>
      )}
      {tab === 2 && (
        <>
          <View style={s.card}>
            <Text style={s.h}>本地运行环境</Text>
            <Text selectable style={s.sub}>
              {version} · SQLite
            </Text>
            <Text style={s.sub}>
              对话与文件保存在本机。云端处理时会向 MiniMax
              发送问题、最近的云端对话、附件和按需检索的资料。本机处理的历史问答会被排除。专家路由会向
              TypeSafe
              发送本轮问题和最近六条云端消息，指定文风的故事还会发送生成内容用于评分。OCR
              会上传选定页面至 ModelBest。媒体生成会在确认后把提示词发送给
              MiniMax，可能产生费用。
            </Text>
          </View>
        </>
      )}
    </Sheet>
  );
}
