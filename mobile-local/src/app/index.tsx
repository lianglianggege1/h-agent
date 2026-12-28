import { useEffect, useRef, useState, useReducer } from "react";
import {
  Alert,
  StyleSheet,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  Switch,
  Keyboard,
  ActivityIndicator,
  Share,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { randomUUID } from "expo-crypto";
import {
  MessagesSquare,
  Compass,
  Layers,
  Library,
  Settings2,
  History,
  SquarePen,
  Trash2,
  Plus,
  ArrowUp,
  Square,
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  Brain,
  Share2,
  FileText,
  X,
  Clock3,
  BookMarked,
  Waypoints,
  ScanText,
  PencilLine,
  RotateCcw,
  ShieldCheck,
  Paperclip,
  Wrench,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Button, Icon, Row, Sheet, c, icons, Logo, s, Answer } from "../ui";
import {
  agents,
  autoSearch,
  sessions,
  resources,
  pages,
  createSession,
  db,
  putMessage,
  putResource,
  messages,
  contextFor,
  pending,
  decide,
  type Mode,
  type Resource,
  type Message,
  type Session,
} from "../storage";
import { start, rpc, cancel, importKeys, credentials } from "../runtime";
import { Settings } from "../Settings";
import { Artifacts, inlineChart } from "../Artifacts";
import { toolHost } from "../host";
import { Resources } from "../Documents";

const sections = ["对话", "智能体", "任务", "资源"];
const nav = [MessagesSquare, Compass, Layers, Library];
const modes = Object.keys(agents) as Mode[];
type Panel = "settings" | "history" | "mode" | "attach" | "tools" | "";
function Steps({ message: m }: { message: Message }) {
  const [open, set] = useState(false);
  if (!m.steps.length) return null;
  return (
    <View style={{ gap: 7 }}>
      <Pressable style={s.row} onPress={() => set(!open)}>
        {m.status === "busy" ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Waypoints size={15} color={c.accent} />
        )}
        <Text style={[s.small, s.grow]}>
          {m.status === "busy"
            ? m.steps.at(-1)?.label
            : "执行记录 · " + m.steps.length + " 步"}
        </Text>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
      </Pressable>
      {open && (
        <View style={s.card}>
          {m.steps.map((step, i) => (
            <View key={i} style={{ gap: 5 }}>
              <Text style={s.small}>
                {i + 1}　{step.label}
              </Text>
              {step.text && <Answer text={step.text} />}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
function initial() {
  return sessions()[0];
}
export default function Home() {
  const [tab, setTab] = useState(0);
  const [panel, open] = useState<Panel>("");
  const [session, setSession] = useState<Session | undefined>(initial);
  const [mode, setMode] = useState<Mode>(session?.mode ?? "chat");
  const [readOnly, read] = useState(!!session?.readonly);
  const [draft, write] = useState("");
  const [filter, search] = useState("");
  const [busy, run] = useState("");
  const [attached, attach] = useState<Resource>();
  const [version, versionSet] = useState("启动中");
  const [ready, connected] = useState(false);
  const [tools, setTools] = useState<{ name: string; description: string }[]>(
    [],
  );
  useEffect(() => {
    if (ready)
      void rpc<{ name: string; description: string }[]>("tools", readOnly)
        .then(setTools)
        .catch(() => setTools([]));
  }, [readOnly, ready]);
  const [configured, setConfigured] = useState(false);
  const [issue, setIssue] = useState("");
  const [, refresh] = useReducer((n) => n + 1, 0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const stick = useRef(true);
  const lock = useRef(false);
  const [keyboard, typing] = useState(false);
  function sync() {
    void credentials()
      .then((k) => setConfigured(!!k.chat))
      .catch(() => setIssue("读取设备凭据失败"));
  }
  useEffect(() => {
    let disposed = false;
    let importing = false;
    async function load() {
      if (disposed || importing || AppState.currentState !== "active") return;
      importing = true;
      try {
        if (await importKeys()) {
          sync();
          open("");
          Alert.alert("已导入设备配置", "模型凭据已保存到安全存储。");
        }
      } catch {
        Alert.alert("导入失败", "请重新运行 Mac 配置工具。");
      } finally {
        importing = false;
      }
    }
    sync();
    let timer: ReturnType<typeof setInterval> | undefined;
    start()
      .then((v) => {
        if (disposed) return;
        versionSet("Node.js " + v);
        connected(true);
        void load();
        timer = setInterval(load, 4000);
      })
      .catch(() => {
        if (!disposed) {
          setIssue("本地引擎启动失败，请完全退出并重开应用");
          versionSet("启动失败");
        }
      });
    const show = Keyboard.addListener("keyboardDidShow", () => typing(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => typing(false));
    return () => {
      disposed = true;
      clearInterval(timer);
      show.remove();
      hide.remove();
    };
  }, []);
  const thread = session ? messages(session.id) : [];
  const history = sessions();
  const tasks = pending();
  function jump(target?: Session, next: Mode = "chat", ro = false) {
    if (lock.current) {
      Alert.alert("请先停止当前回答");
      return;
    }
    open("");
    setTab(0);
    setSession(target);
    setMode(target?.mode ?? next);
    read(target ? !!target.readonly : ro);
    write("");
    attach(undefined);
    stick.current = true;
    search("");
  }
  function remove(target: Session) {
    if (busy) return;
    Alert.alert("删除对话？", "已保存的记忆和知识会保留。", [
      { text: "取消" },
      {
        text: "删除",
        style: "destructive",
        onPress: () => {
          db.runSync("DELETE FROM sessions WHERE id=?", target.id);
          if (session?.id === target.id) jump();
          refresh();
        },
      },
    ]);
  }
  async function send(retry = false) {
    if (lock.current || !ready) return;
    const text = retry ? thread.at(-2)?.text?.trim() : draft.trim();
    if (!text) return;
    if (!configured) {
      open("settings");
      return;
    }
    lock.current = true;
    const id = randomUUID();
    run(id);
    stick.current = true;
    const msg: Message = {
      sid: "",
      id,
      role: "assistant",
      text: "",
      status: "busy",
      state: "",
      proposal: "",
      steps: [],
      error: "",
    };
    let tick: ReturnType<typeof setTimeout> | undefined;
    try {
      const keys = await credentials();
      const data = contextFor(text, attached);
      const current = session ?? createSession(mode, readOnly, text);
      // A failed follow-up may already have created files or submitted a media task.
      // Carry those artifacts forward when replacing its error bubble.
      if (retry)
        msg.steps = thread
          .at(-1)!
          .steps.filter((s) => s.file || s.removed || s.chart || s.media);
      msg.sid = current.id;
      const past = (retry ? thread.slice(0, -2) : thread)
        .filter((m) => m.status === "done" && m.text)
        .slice(-18)
        .map((m) => ({ role: m.role, content: m.text.slice(0, 5000) }));
      db.withTransactionSync(() => {
        db.runSync(
          "UPDATE sessions SET updated=? WHERE id=?",
          Date.now(),
          current.id,
        );
        if (retry)
          db.runSync(
            "DELETE FROM messages WHERE id=? AND status='failed'",
            thread.at(-1)!.id,
          );
        else
          putMessage({
            ...msg,
            id: randomUUID(),
            role: "user",
            text,
            status: "done",
          });
        putMessage(msg);
      });
      setSession(current);
      write("");
      attach(undefined);
      refresh();
      const handleTool = toolHost(
        msg,
        retry ? thread.slice(0, -1) : thread,
        attached,
        readOnly,
        () => {
          putMessage(msg);
          refresh();
        },
      );
      await rpc(
        "chat",
        {
          mode,
          text,
          history: past,
          autoSearch: autoSearch(),
          keys,
          readOnly,
          attachment: attached
            ? attached.kind + " · " + attached.title
            : undefined,
          ...data,
        },
        id,
        (e) => {
          if (e.type === "host") {
            handleTool(e);
            return;
          }
          if (e.type === "step" || e.type === "report")
            msg.steps.push({ label: e.label!, text: e.text });
          if (e.type === "delta") msg.text += e.text;
          if (e.type === "proposal") msg.proposal = e.text!;
          if (!tick)
            tick = setTimeout(() => {
              tick = undefined;
              putMessage(msg);
              refresh();
            }, 100);
        },
      );
      msg.status = "done";
      if (msg.proposal) msg.state = "pending";
    } catch (err) {
      msg.status = "failed";
      msg.error = err instanceof Error ? err.message : "请求失败";
      if (!msg.sid) Alert.alert("发送失败", msg.error);
    } finally {
      clearTimeout(tick);
      lock.current = false;
      run("");
      if (msg.sid) putMessage(msg);
      refresh();
    }
  }
  function approval(id: string, text: string) {
    return (
      <View style={[s.card, { borderColor: "#98CFC0", borderWidth: 1 }]}>
        <View style={s.row}>
          <Brain size={18} color={c.accent} />
          <Text style={s.h}>保存为长期记忆？</Text>
        </View>
        <Text selectable style={s.body}>
          {text}
        </Text>
        <Text style={s.sub}>保存后会在后续提问时提供给模型。</Text>
        <View style={s.row}>
          <Button
            primary
            onPress={() => {
              decide(id, true);
              refresh();
            }}
          >
            确认保存
          </Button>
          <Button
            onPress={() => {
              decide(id, false);
              refresh();
            }}
          >
            拒绝
          </Button>
        </View>
      </View>
    );
  }
  const assistants = (
    <View style={s.card}>
      {modes.map((k) => (
        <Row
          key={k}
          icon={icons[k]}
          label={agents[k][0]}
          detail={agents[k][1]}
          onPress={() => jump(undefined, k, readOnly)}
        />
      ))}
    </View>
  );
  const onlyRead = (
    <View style={[s.card, s.spread]}>
      <View style={s.grow}>
        <Text style={s.h}>只读探索</Text>
        <Text style={s.sub}>
          禁用文件修改、记忆与知识写入、OCR 上传和媒体生成
        </Text>
      </View>
      <Switch
        value={readOnly}
        onValueChange={(v) => {
          if (session) jump(undefined, mode, v);
          else read(v);
        }}
        trackColor={{ true: c.accent }}
      />
    </View>
  );
  const welcome = (
    <View style={{ gap: 20, paddingTop: 18 }}>
      <LinearGradient
        colors={["#E0F5ED", "#F5F7F6"]}
        style={{ padding: 20, gap: 16, borderRadius: 28 }}
      >
        <View style={s.spread}>
          <Logo size={56} />
          <View style={[s.row, { gap: 6 }]}>
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: ready ? c.accent : "#C47926",
              }}
            />
            <Text style={s.small}>{ready ? "本机运行" : version}</Text>
          </View>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={[s.title, { fontSize: 29 }]}>今天想完成什么？</Text>
          <Text style={s.sub}>对话保存在本机 · 模型推理需要联网</Text>
        </View>
        {!configured && (
          <Button primary icon={Settings2} onPress={() => open("settings")}>
            配置模型
          </Button>
        )}
      </LinearGradient>
      <View style={{ gap: 10 }}>
        {(
          [
            [
              "team",
              "拆解项目计划",
              "让多位助手协作分析",
              "请和多位专家一起规划一个新项目。先问我项目目标和时间。",
            ],
            [
              "expert",
              "找一位专家",
              "按问题自动选择领域",
              "请为我的问题匹配专家：",
            ],
          ] as const
        ).map(([k, title, detail, prompt]) => {
          const Glyph = icons[k];
          return (
            <Pressable
              key={k}
              style={[s.card, s.row]}
              onPress={() => {
                setMode(k);
                write(prompt);
              }}
            >
              <View
                style={[
                  s.icon,
                  { backgroundColor: k === "team" ? c.mint : "#EFEAFB" },
                ]}
              >
                <Glyph color={k === "team" ? c.accent : "#6D55AA"} size={22} />
              </View>
              <View style={s.grow}>
                <Text style={s.h}>{title}</Text>
                <Text style={s.sub}>{detail}</Text>
              </View>
              <ArrowUpRight color={c.muted} size={18} />
            </Pressable>
          );
        })}
        <Pressable style={[s.card, s.row]} onPress={() => setTab(3)}>
          <View style={[s.icon, { backgroundColor: "#FCEFD9" }]}>
            <ScanText color="#A76219" size={22} />
          </View>
          <View style={s.grow}>
            <Text style={s.h}>读一份文档</Text>
            <Text style={s.sub}>导入图片或扫描 PDF，核对识别结果</Text>
          </View>
          <ArrowUpRight color={c.muted} size={18} />
        </Pressable>
      </View>
    </View>
  );
  return (
    <SafeAreaView style={s.fill}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={s.grow}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={s.head}>
          {tab === 0 ? (
            <>
              <Icon
                icon={History}
                label="历史会话"
                onPress={() => open("history")}
              />
              <Pressable
                onPress={() => open("mode")}
                style={[s.row, { gap: 6 }]}
              >
                <Text style={s.h}>
                  {agents[mode][0]}
                  {readOnly ? " · 只读" : ""}
                </Text>
                <ChevronDown color={c.muted} size={16} />
              </Pressable>
              <Icon icon={SquarePen} label="新建对话" onPress={() => jump()} />
            </>
          ) : (
            <>
              <Text style={[s.title, { marginLeft: 4 }]}>{sections[tab]}</Text>
              <Icon
                icon={Settings2}
                label="设置"
                onPress={() => open("settings")}
              />
            </>
          )}
        </View>
        {!!issue && (
          <Text style={[s.sub, { paddingHorizontal: 20, color: c.red }]}>
            {issue}
          </Text>
        )}
        {tab === 0 ? (
          <>
            <ScrollView
              ref={scroll}
              contentContainerStyle={[s.pad, { paddingTop: 3 }]}
              keyboardShouldPersistTaps="handled"
              onScrollBeginDrag={() => {
                stick.current = false;
              }}
              onScrollEndDrag={({ nativeEvent: e }) => {
                stick.current =
                  e.contentSize.height -
                    e.contentOffset.y -
                    e.layoutMeasurement.height <
                  64;
              }}
              onContentSizeChange={() => {
                if (stick.current)
                  scroll.current?.scrollToEnd({ animated: false });
              }}
            >
              {!thread.length && welcome}
              {thread.map((m, i) =>
                m.role === "user" ? (
                  <View
                    key={m.id}
                    style={{
                      maxWidth: "92%",
                      alignSelf: "flex-end",
                      backgroundColor: c.mint,
                      paddingHorizontal: 15,
                      paddingVertical: 11,
                      borderRadius: 19,
                      borderBottomRightRadius: 4,
                    }}
                  >
                    <Text selectable style={s.body}>
                      {m.text}
                    </Text>
                  </View>
                ) : (
                  <View key={m.id} style={{ gap: 12, paddingBottom: 8 }}>
                    <View style={s.row}>
                      <Logo size={27} />
                      <Text style={s.h}>{agents[mode][0]}</Text>
                      <Text style={s.sub}>MiniMax-M4</Text>
                    </View>
                    <Steps message={m} />
                    {m.status === "busy" ? (
                      m.text ? (
                        <Text style={s.body}>{m.text}</Text>
                      ) : !m.steps.length ? (
                        <ActivityIndicator color={c.accent} />
                      ) : null
                    ) : (
                      <Answer
                        text={m.text}
                        renderChart={(text, i) => inlineChart(text, ready, i)}
                      />
                    )}
                    <Artifacts steps={m.steps} ready={ready} />
                    {m.state === "pending" && approval(m.id, m.proposal)}
                    {m.state === "saved" && (
                      <Text style={s.small}>已保存到记忆</Text>
                    )}
                    {m.state === "denied" && <Text style={s.sub}>未保存</Text>}
                    {!!m.error && (
                      <Text style={[s.sub, { color: c.red }]}>{m.error}</Text>
                    )}
                    {m.status !== "busy" && (
                      <View style={s.row}>
                        {m.status === "failed" && i === thread.length - 1 && (
                          <Button
                            icon={RotateCcw}
                            onPress={() => void send(true)}
                          >
                            重试
                          </Button>
                        )}
                        {!!m.text && (
                          <>
                            <Icon
                              icon={BookMarked}
                              label="存为知识"
                              onPress={() => {
                                putResource({
                                  id: m.id + "-kb",
                                  kind: "知识",
                                  title:
                                    thread[i - 1]?.text.slice(0, 26) || "回答",
                                  body: m.text,
                                  enabled: 0,
                                });
                                Alert.alert("已保存到知识库");
                              }}
                            />
                            <Icon
                              icon={Share2}
                              label="分享"
                              onPress={() =>
                                void Share.share({ message: m.text })
                              }
                            />
                          </>
                        )}
                        <Icon
                          icon={PencilLine}
                          label="编辑后再发"
                          onPress={() => write(thread[i - 1]?.text ?? "")}
                        />
                      </View>
                    )}
                  </View>
                ),
              )}
            </ScrollView>
            <View style={{ paddingHorizontal: 14, paddingBottom: 10, gap: 6 }}>
              {attached && (
                <View style={s.row}>
                  <Paperclip size={16} color={c.accent} />
                  <Text numberOfLines={1} style={[s.grow, s.small]}>
                    {attached.title} · 本次发送
                  </Text>
                  <Icon
                    icon={X}
                    label="移除"
                    onPress={() => attach(undefined)}
                  />
                </View>
              )}
              <View
                style={[
                  s.card,
                  s.row,
                  {
                    borderWidth: 1,
                    padding: 7,
                    gap: 3,
                    alignItems: "flex-end",
                    borderRadius: 26,
                  },
                ]}
              >
                <Icon
                  icon={Plus}
                  label="添加资料"
                  onPress={() => open("attach")}
                />
                <TextInput
                  style={{
                    flex: 1,
                    fontSize: 16,
                    color: c.ink,
                    minHeight: 42,
                    maxHeight: 135,
                    paddingTop: 11,
                    paddingBottom: 9,
                  }}
                  placeholderTextColor="#748B85"
                  selectionColor={c.accent}
                  multiline
                  maxLength={30000}
                  placeholder="发消息给助手…"
                  value={draft}
                  onChangeText={write}
                />
                <Icon
                  icon={busy ? Square : ArrowUp}
                  label={busy ? "停止" : "发送"}
                  active
                  onPress={() => {
                    if (busy) void cancel(busy);
                    else void send();
                  }}
                />
              </View>
            </View>
          </>
        ) : (
          <ScrollView
            key={tab}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.pad}
          >
            {tab === 1 && (
              <>
                <Text style={s.sub}>选择助手，开始新对话</Text>
                {assistants}
                {onlyRead}
                <Row
                  icon={Wrench}
                  label={"工具箱 · " + tools.length}
                  detail="查看当前模式可用工具"
                  onPress={() => open("tools")}
                />
              </>
            )}
            {tab === 2 && (
              <>
                <Text style={s.h}>待审批 · {tasks.length}</Text>
                {tasks.map((t) => (
                  <View key={t.id}>{approval(t.id, t.proposal)}</View>
                ))}
                {!tasks.length && (
                  <View style={[s.card, s.row]}>
                    <ShieldCheck size={24} color={c.accent} />
                    <Text style={s.sub}>没有待确认的操作</Text>
                  </View>
                )}
                <Text style={s.h}>最近运行</Text>
                <View style={s.card}>
                  {history.map((h) => {
                    const last = messages(h.id).at(-1);
                    return (
                      <Row
                        key={h.id}
                        icon={icons[h.mode]}
                        label={h.title}
                        detail={
                          (last?.status === "busy"
                            ? "运行中"
                            : last?.status === "failed"
                              ? "已中断"
                              : "已完成") +
                          " · " +
                          agents[h.mode][0] +
                          " · " +
                          new Date(h.updated).toLocaleString()
                        }
                        onPress={() => jump(h)}
                      />
                    );
                  })}
                  {!history.length && (
                    <Text style={s.sub}>
                      发起对话后，可在这里查看执行记录。
                    </Text>
                  )}
                </View>
              </>
            )}
            {tab === 3 && (
              <Resources
                refresh={refresh}
                attach={(r) => {
                  attach(r);
                  setTab(0);
                }}
              />
            )}
          </ScrollView>
        )}
        {!keyboard && (
          <View
            style={{
              flexDirection: "row",
              borderTopWidth: StyleSheet.hairlineWidth,
              borderColor: c.edge,
              paddingVertical: 7,
              backgroundColor: c.bg,
            }}
          >
            {nav.map((Glyph, i) => (
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: i === tab }}
                key={i}
                style={{
                  flex: 1,
                  alignItems: "center",
                  gap: 5,
                  paddingVertical: 3,
                }}
                onPress={() => setTab(i)}
              >
                <Glyph
                  size={22}
                  color={tab === i ? c.accent : c.muted}
                  strokeWidth={tab === i ? 2.5 : 1.65}
                />
                <Text
                  style={[s.small, { color: i === tab ? c.accent : c.muted }]}
                >
                  {sections[i]}
                  {i === 2 && tasks.length ? " · " + tasks.length : ""}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </KeyboardAvoidingView>
      {panel === "settings" && (
        <Settings version={version} close={() => open("")} refresh={sync} />
      )}
      {panel === "mode" && (
        <Sheet title="切换助手" close={() => open("")}>
          <Text style={s.sub}>切换助手或权限会开启新会话。</Text>
          {assistants}
          {onlyRead}
          <Row
            icon={Settings2}
            label="模型设置"
            onPress={() => open("settings")}
          />
        </Sheet>
      )}
      {panel === "history" && (
        <Sheet title="历史会话" close={() => open("")}>
          <View style={s.spread}>
            <Button icon={Plus} primary onPress={() => jump()}>
              新建对话
            </Button>
            <Button icon={Settings2} onPress={() => open("settings")}>
              设置
            </Button>
          </View>
          <TextInput
            style={s.field}
            placeholder="搜索标题"
            value={filter}
            onChangeText={search}
          />
          {history
            .filter((h) => h.title.includes(filter))
            .map((h) => (
              <View key={h.id} style={s.row}>
                <View style={s.grow}>
                  <Row
                    icon={Clock3}
                    label={h.title}
                    detail={
                      agents[h.mode][0] +
                      " · " +
                      new Date(h.updated).toLocaleString()
                    }
                    onPress={() => jump(h)}
                  />
                </View>
                <Icon
                  icon={Trash2}
                  label="删除会话"
                  onPress={() => remove(h)}
                />
              </View>
            ))}
          {!history.length && <Text style={s.sub}>暂无历史会话</Text>}
        </Sheet>
      )}
      {panel === "tools" && (
        <Sheet title={"工具箱 · " + tools.length} close={() => open("")}>
          <Text style={s.sub}>
            当前{readOnly ? "只读" : "标准"}
            模式。点选工具可填入调用指令，补充要求后发送。会话文件与历史一起保存在本机。
          </Text>
          {tools.map((t) => (
            <Row
              key={t.name}
              icon={Wrench}
              label={t.name}
              detail={t.description}
              onPress={() => {
                write("请使用 " + t.name + " 工具，" + draft);
                open("");
                setTab(0);
              }}
            />
          ))}
        </Sheet>
      )}
      {panel === "attach" && (
        <Sheet title="加入本次对话" close={() => open("")}>
          <Text style={s.sub}>
            选中的内容会随下一条问题发给模型，最多使用前 24,000 个字符。
          </Text>
          <Button
            primary
            icon={ScanText}
            onPress={() => {
              open("");
              setTab(3);
            }}
          >
            导入文件或识别图片
          </Button>
          <Row
            icon={Wrench}
            label={"查看工具箱 · " + tools.length}
            detail="搜索、文件、知识、图表和媒体生成"
            onPress={() => open("tools")}
          />
          {pages().map((p) => (
            <Row
              icon={ScanText}
              key={p.id}
              label={p.name}
              detail={"扫描页 · " + p.status}
              onPress={() => {
                attach({
                  id: p.id,
                  title: p.name,
                  kind: "扫描页",
                  enabled: 0,
                  body: "",
                });
                if (!draft)
                  write(
                    p.blocks.length
                      ? "请复核本页的 OCR 结果。"
                      : "请使用 ocr_document 识别本页并整理文字。",
                  );
                open("");
              }}
            />
          ))}
          {resources().map((r) => (
            <Row
              icon={FileText}
              key={r.id}
              label={r.title}
              detail={r.body}
              onPress={() => {
                attach(r);
                open("");
              }}
            />
          ))}
        </Sheet>
      )}
    </SafeAreaView>
  );
}
