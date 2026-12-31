import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, Text, TextInput, View } from "react-native";
import { File } from "expo-file-system";
import * as Picker from "expo-document-picker";
import * as SecureStore from "expo-secure-store";
import { randomUUID } from "expo-crypto";
import { FileUp, ReceiptText } from "lucide-react-native";
import { Button, Row, Sheet, c, s } from "./ui";
import { rpc } from "./runtime";
import type { BillPreview, BillSummary } from "../shared/bills";

async function aliasKey() {
  const key = "bills.alias.v1";
  const current = await SecureStore.getItemAsync(key);
  if (current) return current;
  const value = randomUUID();
  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return value;
}
function cleanup(uri?: string) {
  if (!uri) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    /* OS may already have evicted the cache entry */
  }
}
function dates(range: { first: string; last: string }) {
  const start = range.first.slice(0, 10),
    end = range.last.slice(0, 10);
  return start === end ? start : start + " 至 " + end;
}

export function BillPanel() {
  const [visible, show] = useState(false);
  const [summary, set] = useState<BillSummary[]>([]);
  const [preview, review] = useState<BillPreview>();
  const [busy, work] = useState("");
  const [issue, error] = useState("");
  const [password, type] = useState("");
  const [encrypted, unlock] = useState(false);
  const [notice, notify] = useState("");
  const file = useRef<string | undefined>(undefined);
  const token = useRef<string | undefined>(undefined);
  const mounted = useRef(true);
  function release() {
    cleanup(file.current);
    file.current = undefined;
    if (token.current) void rpc("billDiscard", token.current).catch(() => {});
    token.current = undefined;
  }
  function reset() {
    release();
    type("");
    unlock(false);
    review(undefined);
    error("");
    notify("");
  }
  useEffect(() => {
    mounted.current = true;
    void rpc<BillSummary[]>("billSummary", {})
      .then(set)
      .catch(() => error("账单库未就绪，请稍后重试。"));
    return () => {
      mounted.current = false;
      release();
    };
  }, []);
  async function parse() {
    work("正在解析…");
    error("");
    let retry = false;
    try {
      const result = await rpc<BillPreview>("billPreview", {
        uri: file.current,
        password,
        key: await aliasKey(),
      });
      token.current = result.token;
      if (!mounted.current) {
        release();
        return;
      }
      review(result);
    } catch (e) {
      const message = e instanceof Error ? e.message : "解析失败";
      retry = message.includes("解压密码");
      if (message !== "需要解压密码") error(message);
    } finally {
      if (!retry) {
        cleanup(file.current);
        file.current = undefined;
      }
      type("");
      unlock(retry);
      work("");
    }
  }
  async function pick() {
    reset();
    work("选择文件…");
    try {
      const result = await Picker.getDocumentAsync({
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      file.current = asset.uri;
      if (!mounted.current) {
        release();
        return;
      }
      if (!/\.(zip|xlsx|csv)$/i.test(asset.name)) {
        release();
        error("请选择 CSV、XLSX 或 ZIP 文件。");
        return;
      }
      await parse();
    } catch {
      release();
      error("无法打开文件，请先保存到本机再试。");
    } finally {
      work("");
    }
  }
  async function save(batch?: BillPreview) {
    work(batch ? "正在导入…" : "正在清除…");
    try {
      const rows = await rpc<BillSummary[]>(
        batch ? "billCommit" : "billClear",
        batch?.token ?? {},
      );
      token.current = undefined;
      reset();
      set(rows);
      notify(
        batch
          ? "已新增 " + batch.added + " 笔，更新 " + batch.updated + " 笔。"
          : "已清除本机账单。",
      );
    } catch (e) {
      error(e instanceof Error ? e.message : "操作失败，请重试。");
    } finally {
      work("");
    }
  }
  const total = summary.reduce((sum, r) => sum + r.count, 0);
  return (
    <>
      <Row
        icon={ReceiptText}
        label="账单"
        meta={total ? total + " 笔" : "微信、支付宝"}
        onPress={() => show(true)}
      />
      {visible && (
        <Sheet
          title="账单"
          close={() => {
            if (!busy) {
              reset();
              show(false);
            }
          }}
        >
          {encrypted ? (
            <View style={s.card}>
              <Text style={s.h}>输入解压密码</Text>
              <Text style={s.sub}>
                使用支付平台提供的密码，仅用于本次解压。
              </Text>
              <TextInput
                autoFocus
                secureTextEntry
                value={password}
                onChangeText={type}
                autoCapitalize="none"
                autoCorrect={false}
                style={s.field}
                placeholder="解压密码"
                onSubmitEditing={() => {
                  if (password && !busy) void parse();
                }}
              />
              <View style={s.row}>
                <Button
                  disabled={!!busy || !password}
                  primary
                  onPress={() => void parse()}
                >
                  解压
                </Button>
                <Button disabled={!!busy} onPress={reset}>
                  取消
                </Button>
              </View>
            </View>
          ) : preview ? (
            <View style={s.card}>
              <Text style={s.h}>{preview.platform}账单 · 导入预览</Text>
              <Text style={s.sub}>{dates(preview)}</Text>
              <View style={s.divider} />
              {(
                [
                  ["新增", preview.added],
                  ["更新", preview.updated],
                  ["重复", preview.duplicates],
                  ["异常", preview.invalid],
                ] as const
              ).map(([name, n]) => (
                <View key={name} style={s.spread}>
                  <Text style={s.body}>{name}</Text>
                  <Text style={s.h}>{n} 笔</Text>
                </View>
              ))}
              {!!preview.invalid && (
                <Text style={s.sub}>
                  跳过异常行（{preview.invalidRows.join("、")}
                  {preview.invalid > 8 ? " 等" : ""}）。
                </Text>
              )}
              {!!preview.updated && (
                <Text style={s.sub}>相同交易号的变更将以当前文件为准。</Text>
              )}
              <View style={s.row}>
                {preview.added + preview.updated > 0 && (
                  <Button
                    disabled={!!busy}
                    primary
                    onPress={() => void save(preview)}
                  >
                    确认导入
                  </Button>
                )}
                <Button disabled={!!busy} onPress={reset}>
                  {preview.added + preview.updated ? "取消" : "返回"}
                </Button>
              </View>
            </View>
          ) : (
            <>
              <View style={s.card}>
                <Text style={s.h}>导入个人账单</Text>
                <Text style={s.sub}>
                  在微信或支付宝导出「用于个人对账」的文件。支持 CSV、XLSX
                  和含一份账单的 ZIP，最大 25 MB。
                </Text>
                <Button
                  primary
                  disabled={!!busy}
                  icon={FileUp}
                  onPress={() => void pick()}
                >
                  选择文件
                </Button>
              </View>
              {!!total && (
                <View style={s.card}>
                  {summary.map((r) => (
                    <View key={r.platform} style={s.spread}>
                      <View style={s.grow}>
                        <Text style={s.h}>{r.platform}</Text>
                        <Text style={s.sub}>{dates(r)}</Text>
                      </View>
                      <Text style={s.body}>{r.count} 笔</Text>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
          {!!busy && <Text style={s.sub}>{busy}</Text>}
          {!!issue && <Text style={[s.sub, { color: c.red }]}>{issue}</Text>}
          {!!notice && <Text style={s.small}>{notice}</Text>}
          <Text style={s.sub}>
            账单在本机解析，导入时遮盖长号码并替换交易标识。商户、金额、时间和部分备注仍可识别个人。通用和协作助手可直接查询，使用云端模型时会发送查询结果。可在工具授权中心关闭
            local_sql_query。
          </Text>
          {!!total && !encrypted && !preview && (
            <Pressable
              accessibilityRole="button"
              disabled={!!busy}
              style={{ paddingVertical: 12 }}
              onPress={() =>
                Alert.alert(
                  "清除全部账单？",
                  "删除本机账单表中的所有交易。原始文件和已有聊天记录会保留。",
                  [
                    { text: "取消", style: "cancel" },
                    {
                      text: "清除",
                      style: "destructive",
                      onPress: () => void save(),
                    },
                  ],
                )
              }
            >
              <Text style={{ color: c.red }}>清除全部账单</Text>
            </Pressable>
          )}
        </Sheet>
      )}
    </>
  );
}
