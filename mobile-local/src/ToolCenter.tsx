import { useReducer, useState, useEffect, useRef } from "react";
import {
  Alert,
  Text,
  View,
  TextInput,
  Platform,
  Linking,
  Switch,
  Pressable,
} from "react-native";
import { Bell, ShieldCheck, Trash2 } from "lucide-react-native";
import {
  isPhone,
  phoneTools,
  safeLink,
  localTime,
  type PhoneName,
} from "../shared/phone";
import { rpc } from "./runtime";
import {
  db,
  shortcuts,
  policyFor,
  savePolicy,
  autoSearch,
  setAutoSearch,
  reminders,
  runs,
} from "./storage";
import { runPhone } from "./phone";
import { Button, Sheet, Icon, Row, s, c } from "./ui";

const names = Object.keys(phoneTools) as PhoneName[];
type Tool = { name: string; description: string };
export function ToolCenter({ close }: { close: () => void }) {
  const [tab, setTab] = useState(0);
  const [catalog, set] = useState<Tool[]>([]);
  const [name, rename] = useState("");
  const [url, update] = useState("");
  const [filter, search] = useState("");
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    void rpc<Tool[]>("tools", false)
      .then(set)
      .catch(() => Alert.alert("工具列表暂不可用"));
  }, []);
  const ios = Platform.OS === "ios";
  function add() {
    const id = name.trim(),
      link = url.trim();
    if (!id || id.length > 100 || (!ios && !safeLink(link, true)))
      return Alert.alert("请填写有效名称和应用链接");
    if (shortcuts().some((row) => row.name === id))
      return Alert.alert("此名称已添加，请先移除旧配置");
    db.runSync("INSERT INTO shortcuts VALUES(?,?)", id, ios ? "" : link);
    rename("");
    update("");
    refresh();
  }
  const tools =
    tab === 0
      ? names.map((n) => ({ name: n, description: phoneTools[n][1] }))
      : catalog.filter((t) => !isPhone(t.name));
  return (
    <Sheet title="工具授权中心" close={close}>
      <View
        style={{
          flexDirection: "row",
          padding: 3,
          borderRadius: 14,
          backgroundColor: c.edge,
        }}
      >
        {["手机", "其他工具", "快捷指令", "记录"].map((t, i) => (
          <Pressable
            key={t}
            accessibilityRole="tab"
            accessibilityState={{ selected: i === tab }}
            style={{
              flex: 1,
              alignItems: "center",
              paddingVertical: 10,
              borderRadius: 11,
              backgroundColor: tab === i ? c.white : "transparent",
            }}
            onPress={() => {
              setTab(i);
              search("");
            }}
          >
            <Text style={[s.small, { color: tab === i ? c.accent : c.muted }]}>
              {t}
            </Text>
          </Pressable>
        ))}
      </View>
      {tab < 2 && (
        <>
          <Text style={s.sub}>
            关闭后，助手无法调用该工具。开启后仍需遵守单次确认和系统权限。只读模式会隐藏写入和跳转工具。
          </Text>
          {tab === 0 && (
            <Button
              icon={ShieldCheck}
              onPress={() =>
                void Linking.openSettings().catch(() =>
                  Alert.alert("请打开系统设置"),
                )
              }
            >
              管理系统权限
            </Button>
          )}
          <TextInput
            value={filter}
            onChangeText={search}
            placeholder="查找工具"
            style={s.field}
            autoCapitalize="none"
          />
          {tools
            .filter((t) =>
              [
                t.name,
                t.description,
                isPhone(t.name) ? phoneTools[t.name][0] : "",
              ]
                .join(" ")
                .toLowerCase()
                .includes(filter.toLowerCase()),
            )
            .map(({ name: id, description }) => {
              const enabled = policyFor(id) !== "deny";
              return (
                <View key={id} style={s.card}>
                  <View style={s.spread}>
                    <View style={s.grow}>
                      <Text style={s.h}>
                        {isPhone(id) ? phoneTools[id][0] : id}
                      </Text>
                      {isPhone(id) && <Text style={s.small}>{id}</Text>}
                    </View>
                    <Switch
                      value={enabled}
                      accessibilityLabel={id}
                      trackColor={{ true: c.accent }}
                      onValueChange={(v) => {
                        savePolicy(id, v ? "ask" : "deny");
                        refresh();
                      }}
                    />
                  </View>
                  <Text style={s.sub}>{description}</Text>
                  {enabled && id === "weather_query" && (
                    <View style={s.spread}>
                      <Text style={[s.sub, s.grow]}>
                        指定城市时免确认，定位仍须确认
                      </Text>
                      <Switch
                        value={policyFor(id) === "allow"}
                        onValueChange={(v) => {
                          savePolicy(id, v ? "allow" : "ask");
                          refresh();
                        }}
                      />
                    </View>
                  )}
                  {enabled && id === "web_search" && (
                    <View style={s.spread}>
                      <Text style={s.sub}>通用助手免确认</Text>
                      <Switch
                        value={autoSearch()}
                        onValueChange={(v) => {
                          setAutoSearch(v);
                          refresh();
                        }}
                      />
                    </View>
                  )}
                </View>
              );
            })}
        </>
      )}
      {tab === 2 && (
        <>
          <Text style={s.sub}>
            {ios
              ? "输入已在苹果「快捷指令」中创建的准确名称。"
              : "为支持应用链接的操作配置一个名称和固定的深层链接。"}{" "}
            每次运行都会先展示名称和目标供确认。
          </Text>
          <TextInput
            maxLength={100}
            style={s.field}
            placeholder="快捷指令名称"
            value={name}
            onChangeText={rename}
          />
          {!ios && (
            <TextInput
              maxLength={1200}
              style={s.field}
              placeholder="应用链接，例如 https://…"
              autoCapitalize="none"
              value={url}
              onChangeText={update}
            />
          )}
          <Button primary onPress={add}>
            添加到允许列表
          </Button>
          {shortcuts().map((row) => (
            <View style={[s.card, s.spread]} key={row.name}>
              <View style={s.grow}>
                <Text style={s.h}>{row.name}</Text>
                {!!row.link && <Text style={s.sub}>{row.link}</Text>}
              </View>
              <Icon
                icon={Trash2}
                label="移除授权"
                onPress={() => {
                  db.runSync("DELETE FROM shortcuts WHERE name=?", row.name);
                  refresh();
                }}
              />
            </View>
          ))}
        </>
      )}
      {tab === 3 && (
        <>
          <Text style={s.sub}>
            最近的手机工具调用。此处仅记录时间、工具名和结果状态。
          </Text>
          {!runs().length && <Text style={s.body}>暂无记录</Text>}
          {runs().map((r, i) => (
            <View key={i} style={s.card}>
              <View style={s.spread}>
                <Text style={s.h}>
                  {isPhone(r.name) ? phoneTools[r.name][0] : r.name}
                </Text>
                <Text style={s.small}>{r.status}</Text>
              </View>
              <Text style={s.sub}>{new Date(r.created).toLocaleString()}</Text>
            </View>
          ))}
        </>
      )}
    </Sheet>
  );
}
export function ReminderPanel() {
  const [show, open] = useState(false);
  const [title, edit] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function create() {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const outcome = await runPhone(
        "reminder_create",
        { title: title.trim(), at: time.trim().replace(" ", "T") },
        false,
        () => active.current,
        async () => true,
        () => {},
      );
      if (!active.current) return;
      if (typeof outcome === "string") Alert.alert("未创建提醒", outcome);
      else {
        open(false);
        edit("");
        Alert.alert(
          "已提交提醒",
          Platform.OS === "ios"
            ? "可在系统提醒事项中管理。"
            : "到期后通过本机通知提醒，省电策略可能导致延迟。",
        );
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Row
        icon={Bell}
        label="新建提醒"
        detail="直接提交给本机，无需调用模型"
        onPress={() => {
          setTime(localTime(new Date(Date.now() + 3600000)).replace("T", " "));
          open(true);
        }}
      />
      {!!reminders().length && (
        <Text style={s.sub}>最近提交记录 · 仅供核对，不同步系统后续修改</Text>
      )}
      {reminders()
        .slice(0, 5)
        .map((r) => (
          <View key={r.id}>
            <Text style={s.h}>{r.title}</Text>
            <Text style={s.sub}>
              {r.kind === "notification_send" ? "本地通知" : "提醒"} ·{" "}
              {new Date(r.due).toLocaleString()}
            </Text>
          </View>
        ))}
      {show && (
        <Sheet
          title="新建提醒"
          close={() => {
            if (!busy) open(false);
          }}
        >
          <TextInput
            placeholder="提醒我做什么？"
            style={s.field}
            value={title}
            onChangeText={edit}
            maxLength={100}
          />
          <Text style={s.sub}>本地时间 · 年-月-日 时:分</Text>
          <TextInput
            style={s.field}
            value={time}
            onChangeText={setTime}
            maxLength={16}
            keyboardType="numbers-and-punctuation"
          />
          <View style={s.row}>
            {[10, 30, 60].map((m) => (
              <Button
                key={m}
                onPress={() =>
                  setTime(
                    localTime(new Date(Date.now() + m * 60000)).replace(
                      "T",
                      " ",
                    ),
                  )
                }
              >
                {m + " 分钟后"}
              </Button>
            ))}
          </View>
          <Button
            primary
            disabled={busy || !title.trim()}
            onPress={() => void create()}
          >
            {busy
              ? "提交中…"
              : Platform.OS === "ios"
                ? "添加至系统提醒事项"
                : "设置本地提醒"}
          </Button>
        </Sheet>
      )}
    </View>
  );
}
