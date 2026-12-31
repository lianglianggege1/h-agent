import { sqlTool } from "../../shared/bills";
import { ownerFor } from "../library";
import { ChatModelPicker } from "../ChatModelPicker";
import type { Backend } from "../../shared/qwen";
import { ToolCenter, ReminderPanel } from "../ToolCenter";
import { localTime, phoneTools, isPhone } from "../../shared/phone";
import { useEffect, useRef, useState, useReducer } from "react";
import {
  Alert,
  StyleSheet,
  AppState,
  KeyboardAvoidingView,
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
  MessageCircle,
  Bot,
  ListChecks,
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
import { Directory, Welcome, Activity } from "../Assistants";
import { type Approval, approvals, canUseTool } from "../../shared/agents";
import {
  Button,
  Icon,
  Row,
  Tabs,
  Sheet,
  c,
  icons,
  Logo,
  s,
  Answer,
} from "../ui";
import {
  agents,
  autoSearch,
  disabledTools,
  sessions,
  resources,
  pages,
  createSession,
  sessionModel,
  saveSessionModel,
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
import {
  startModel,
  beginTurn,
  finishTurn,
  interrupt,
  useQwen,
  checkModel,
} from "../qwen";
import { start, rpc, importKeys, credentials } from "../runtime";
import { Settings } from "../Settings";
import { Artifacts, inlineChart } from "../Artifacts";
import { toolHost } from "../host";
import { Resources, type Collection } from "../Documents";

const sections = ["对话", "智能体", "任务", "资源"];
const nav = [MessageCircle, Bot, ListChecks, Library];

type Panel =
  | Collection
  | "access"
  | "settings"
  | "keys"
  | "history"
  | "mode"
  | "attach"
  | "tools"
  | "";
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
  const [taskView, viewTasks] = useState(0);
  const [panel, open] = useState<Panel>("");
  const [session, setSession] = useState<Session | undefined>(initial);
  const [mode, setMode] = useState<Mode>(session?.mode ?? "chat");
  const [readOnly, read] = useState(!!session?.readonly);
  const [permission, setPermission] = useState<Approval>(
    session?.approval ?? (readOnly ? "EXPLORE" : "DEFAULT"),
  );
  const [promptId, setPrompt] = useState(session?.promptId);
  const profiles = resources().filter((r) => r.kind === "提示词");
  const title =
    profiles.find((r) => r.id === promptId && r.enabled)?.title ??
    (promptId ? "已停用的个人助手" : agents[mode][0]);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pendingAnswer = useRef<((ok: boolean) => void) | undefined>(undefined);
  const [request, ask] = useState<{
    title: string;
    text: string;
    answer: (ok: boolean) => void;
  }>();
  const [draft, write] = useState("");
  const [filter, search] = useState("");
  const [busy, run] = useState("");
  const [attached, attach] = useState<Resource>();
  const [version, versionSet] = useState("启动中");
  const [ready, connected] = useState(false);
  const [catalog, setTools] = useState<{ name: string; description: string }[]>(
    [],
  );
  useEffect(() => {
    if (ready)
      void rpc<{ name: string; description: string }[]>("tools", readOnly)
        .then(setTools)
        .catch(() => setTools([]));
  }, [readOnly, ready]);
  const qwen = useQwen();
  const [choice, choose] = useState<Backend | undefined>(() =>
    sessionModel(session?.id),
  );
  const backend = choice ?? (qwen.enabled ? "auto" : "cloud");
  const switching = qwen.phase === "starting" || qwen.phase === "stopping";
  function selectBackend(next: Backend) {
    if (lock.current || switching) return;
    choose(next);
    if (session) saveSessionModel(session.id, next);
    if (next === "cloud") {
      if (!configured) open("keys");
    } else if (!qwen.enabled) {
      if (qwen.phase === "stopped")
        void startModel().catch(() => open("settings"));
      else open("settings");
    }
  }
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
        void checkModel();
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
  const disabled = disabledTools();
  const tools = catalog.filter(
    (t) =>
      canUseTool(mode, t.name) &&
      !disabled.includes(t.name) &&
      (backend !== "local" || isPhone(t.name) || t.name === sqlTool),
  );
  const thread = session ? messages(session.id) : [];
  const history = sessions();
  const tasks = pending();
  function jump(
    target?: Session,
    next: Mode = "chat",
    ro = false,
    prompt?: string,
  ) {
    if (lock.current) {
      Alert.alert("请先停止当前回答");
      return;
    }
    open("");
    setTab(0);
    setSession(target);
    choose(sessionModel(target?.id));
    setMode(target?.mode ?? next);
    read(target ? !!target.readonly : ro);
    setPermission(
      target?.approval ??
        ((target ? target.readonly : ro) ? "EXPLORE" : "DEFAULT"),
    );
    setPrompt(target?.promptId ?? prompt);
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
  async function send(retry = false, explicit?: string) {
    if (lock.current || !ready) return;
    if (promptId && !profiles.some((p) => p.id === promptId && p.enabled)) {
      Alert.alert(
        "个人助手已停用",
        "请到资源页启用对应提示词，或选择其他助手开启新会话。",
      );
      return;
    }
    const text = retry
      ? thread.at(-2)?.text?.trim()
      : (explicit ?? draft.trim());
    if (!text) return;
    if (switching) return;
    if (backend === "cloud" ? !configured : !qwen.enabled) {
      open(backend === "cloud" ? "keys" : "settings");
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
      beginTurn(id);
      if (backend === "auto")
        msg.steps.push({ label: "智能判断", model: "routing" });
      if (backend === "local")
        msg.steps.push({ label: "手动选择 · 仅本机", model: "local" });
      if (choice === "cloud")
        msg.steps.push({ label: "手动选择 · 云端", model: "cloud" });
      const keys = backend === "local" ? {} : await credentials();
      const data = contextFor(mode, promptId, attached);
      const current =
        session ?? createSession(mode, readOnly, text, permission, promptId);
      // A failed follow-up may already have created files or submitted a media task.
      // Carry those artifacts forward when replacing its error bubble.
      if (retry)
        msg.steps.push(
          ...thread
            .at(-1)!
            .steps.filter(
              (s) => s.file || s.removed || s.chart || s.media || s.photos,
            ),
        );
      msg.sid = current.id;
      const previous = retry ? thread.slice(0, -2) : thread;
      const past = previous
        .flatMap((m, i) => {
          const reply = previous[i + 1];
          if (
            m.role !== "user" ||
            reply?.role !== "assistant" ||
            reply.status !== "done" ||
            !reply.text
          )
            return [];
          const local = reply.steps.some((step) => step.model === "local");
          return [m, reply].map((item) => ({
            role: item.role,
            content: item.text.slice(0, 5000),
            local,
          }));
        })
        .slice(-18);
      db.withTransactionSync(() => {
        if (!session && choice) saveSessionModel(current.id, choice);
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
        ownerFor(mode, promptId),
        msg,
        retry ? thread.slice(0, -1) : thread,
        attached,
        readOnly,
        () => {
          putMessage(msg);
          refresh();
        },
        mode === "team" ? permission : undefined,
        mode === "team"
          ? (title, text) =>
              new Promise<boolean>((resolve) => {
                stick.current = true;
                Keyboard.dismiss();
                setTab(0);
                open("");
                pendingAnswer.current = resolve;
                ask({
                  title,
                  text,
                  answer: (ok) => {
                    pendingAnswer.current = undefined;
                    ask(undefined);
                    resolve(ok);
                  },
                });
              })
          : undefined,
      );
      const prior = thread.findLast((m) => m.steps.some((step) => step.plan));
      const previousPlan = prior?.steps.findLast((step) => step.plan)?.plan;
      const localPlan = prior?.steps.some((step) => step.model === "local");
      await rpc(
        "chat",
        {
          mode,
          text,
          history: past,
          plan: mode === "plan" ? previousPlan : undefined,
          planLocal: !!localPlan,
          backend,
          autoSearch: autoSearch(),
          clock:
            localTime() +
            " " +
            new Date().toLocaleDateString("zh-CN", { weekday: "long" }) +
            " " +
            (Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""),
          disabled: disabledTools(),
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
          if (e.type === "step" || e.type === "report") {
            if (e.plan) msg.steps = msg.steps.filter((step) => !step.plan);
            msg.steps.push({
              label: e.label!,
              text: e.text,
              model: e.model,
              work: e.work,
              plan: e.plan,
            });
          }
          if (e.type === "delta")
            msg.text = msg.steps.some((step) => step.model === "local")
              ? e.text!
              : msg.text + e.text!;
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
      pendingAnswer.current?.(false);
      pendingAnswer.current = undefined;
      ask(undefined);
      finishTurn(id);
      clearTimeout(tick);
      lock.current = false;
      run("");
      if (msg.sid) putMessage(msg);
      refresh();
    }
  }
  function assistantName(h: Session) {
    return (
      profiles.find((r) => r.id === h.promptId)?.title ??
      (h.promptId ? "已移除的个人助手" : agents[h.mode][0])
    );
  }
  function approval(id: string, text: string, owner?: Session) {
    return (
      <View style={[s.card, { borderColor: c.edge, borderWidth: 1 }]}>
        <View style={s.row}>
          <Brain size={18} color={c.accent} />
          <Text style={s.h}>保存为长期记忆？</Text>
        </View>
        {owner && (
          <Text style={s.small}>
            {assistantName(owner)} · {owner.title}
          </Text>
        )}
        <Text selectable style={s.body}>
          {text}
        </Text>
        <Text style={s.sub}>
          写入本次对话所属助手的
          MEMORY.md。启用后会用于后续提问，云端处理时会发送给模型。
        </Text>
        <View style={s.row}>
          <Button
            primary
            onPress={() => {
              try {
                decide(id, true);
              } catch (error) {
                Alert.alert("记忆未保存", String(error));
                return;
              }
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
  function pick(next: Mode, prompt?: string) {
    if (lock.current) return;
    if (session) {
      jump(undefined, next, readOnly, prompt);
      return;
    }
    setMode(next);
    setPrompt(prompt);
    setPermission(readOnly ? "EXPLORE" : "DEFAULT");
    setTab(0);
    open("");
  }
  const assistants = <Directory pick={pick} />;
  const onlyRead = (
    <View style={[s.card, s.spread]}>
      <View style={s.grow}>
        <Text style={s.h}>只读探索</Text>
        <Text style={s.sub}>
          禁用文件修改、记忆与知识写入、OCR 上传和媒体生成
        </Text>
      </View>
      <Switch
        accessibilityLabel="只读探索"
        value={readOnly}
        onValueChange={(v) => {
          if (session) jump(undefined, mode, v, promptId);
          else {
            read(v);
            setPermission(v ? "EXPLORE" : "DEFAULT");
          }
        }}
        trackColor={{ true: c.accent }}
      />
    </View>
  );
  const welcome = (
    <Welcome
      suggest={!promptId && !draft.trim() && !attached}
      mode={mode}
      approval={permission}
      setApproval={(a) => {
        setPermission(a);
        read(a === "EXPLORE");
      }}
      fill={(t) => {
        write(t);
        input.current?.focus();
      }}
    />
  );
  return (
    <SafeAreaView style={s.fill}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={s.grow} behavior="padding">
        <View style={s.head}>
          {tab === 0 ? (
            <>
              <Icon
                icon={History}
                label="历史会话"
                onPress={() => open("history")}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={"切换助手，当前为" + title}
                onPress={() => open("mode")}
                style={[s.row, { gap: 5, flexShrink: 1, minHeight: 44 }]}
              >
                <View style={{ alignItems: "center", flexShrink: 1 }}>
                  {session && (
                    <Text numberOfLines={1} style={s.h}>
                      {session.title}
                    </Text>
                  )}
                  <Text numberOfLines={1} style={session ? s.sub : s.h}>
                    {title}
                    {mode === "team" && session
                      ? " · " + approvals[permission]
                      : readOnly
                        ? " · 只读"
                        : ""}
                  </Text>
                </View>
                <ChevronDown color={c.muted} size={15} />
              </Pressable>
              <Icon
                icon={SquarePen}
                label="新建对话"
                onPress={() => jump(undefined, mode, readOnly, promptId)}
              />
            </>
          ) : (
            <>
              <Text style={[s.title, { marginLeft: 4 }]}>{sections[tab]}</Text>
              {tab === 1 ? (
                <Icon
                  icon={Wrench}
                  label="工具箱"
                  onPress={() => open("tools")}
                />
              ) : tab === 2 ? (
                <View style={{ height: 42 }} />
              ) : (
                <Icon
                  icon={Settings2}
                  label="模型设置"
                  onPress={() => open("settings")}
                />
              )}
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
              style={s.grow}
              contentContainerStyle={[
                s.pad,
                thread.length
                  ? { paddingTop: 12, gap: 22 }
                  : {
                      flexGrow: 1,
                      justifyContent: "center",
                      paddingBottom: keyboard ? 10 : 54,
                    },
              ]}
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
                if (stick.current && thread.length)
                  scroll.current?.scrollToEnd({ animated: false });
                else if (!thread.length)
                  scroll.current?.scrollTo({ y: 0, animated: false });
              }}
            >
              {!thread.length && !keyboard && welcome}
              {thread.map((m, i) =>
                m.role === "user" ? (
                  <View
                    key={m.id}
                    style={{
                      maxWidth: "88%",
                      alignSelf: "flex-end",
                      backgroundColor: c.bubble,
                      paddingHorizontal: 15,
                      paddingVertical: 11,
                      borderRadius: 15,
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
                      <Logo size={23} />
                      <Text numberOfLines={1} style={[s.h, { flexShrink: 1 }]}>
                        {title}
                      </Text>
                      <Text style={s.sub}>
                        {m.steps.some((step) => step.model === "local")
                          ? "Qwen3-4B · 本机"
                          : m.steps.some((step) => step.model === "cloud")
                            ? "MiniMax-M4 · 云端"
                            : m.steps.some((step) => step.model === "routing")
                              ? "Qwen3-4B · 路由"
                              : "MiniMax-M4"}
                      </Text>
                    </View>
                    <Activity
                      message={m}
                      latest={i === thread.length - 1 && !busy}
                      resume={(t) => void send(false, t)}
                    />
                    <Steps message={m} />
                    {m.id === busy && request && (
                      <View style={s.card}>
                        <Text style={s.h}>需要你的批准</Text>
                        <Text style={s.body}>{request.title}</Text>
                        <Text selectable style={s.sub}>
                          {request.text}
                        </Text>
                        <View style={[s.row, { flexWrap: "wrap" }]}>
                          <Button primary onPress={() => request.answer(true)}>
                            允许执行
                          </Button>
                          <Button onPress={() => request.answer(false)}>
                            拒绝
                          </Button>
                          <Button
                            onPress={() => {
                              request.answer(false);
                              interrupt(busy);
                            }}
                          >
                            停止任务
                          </Button>
                        </View>
                      </View>
                    )}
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
                      <Text style={s.small}>已保存到长期记忆 · MEMORY.md</Text>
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
              {backend !== "cloud" && (!qwen.enabled || switching) && (
                <Pressable onPress={() => open("settings")}>
                  <Text style={s.small}>
                    {switching
                      ? "正在切换本地模型…"
                      : "本地模型未启动，点此管理"}
                  </Text>
                </Pressable>
              )}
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
              <View style={[s.card, { padding: 8, gap: 4, borderRadius: 18 }]}>
                <TextInput
                  style={{
                    paddingHorizontal: 10,
                    fontSize: 16,
                    color: c.ink,
                    minHeight: 42,
                    maxHeight: 135,
                    paddingTop: 9,
                    paddingBottom: 9,
                  }}
                  placeholderTextColor={c.muted}
                  selectionColor={c.accent}
                  multiline
                  maxLength={30000}
                  ref={input}
                  placeholder="输入消息…"
                  accessibilityLabel={"发消息给" + title}
                  value={draft}
                  onChangeText={write}
                />
                <View style={[s.row, { gap: 8 }]}>
                  <Icon
                    icon={Plus}
                    label="添加资料或工具"
                    onPress={() => open("attach")}
                  />
                  <ChatModelPicker
                    value={backend}
                    disabled={!!busy || switching}
                    select={selectBackend}
                    settings={() => open("settings")}
                  />
                  <View style={s.grow} />
                  <Icon
                    disabled={!busy && (!draft.trim() || !ready || switching)}
                    icon={busy ? Square : ArrowUp}
                    label={busy ? "停止" : "发送"}
                    active
                    onPress={() => {
                      if (busy) interrupt(busy);
                      else void send();
                    }}
                  />
                </View>
              </View>
            </View>
          </>
        ) : (
          <ScrollView
            key={tab}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.pad}
          >
            {tab === 1 && assistants}
            {tab === 2 && (
              <>
                <Tabs
                  labels={[
                    "最近运行",
                    tasks.length ? "待审批 " + tasks.length : "待审批",
                    "提醒",
                  ]}
                  value={taskView}
                  select={viewTasks}
                />
                {taskView === 2 && <ReminderPanel />}
                {taskView === 1 &&
                  (tasks.length ? (
                    tasks.map((t) => (
                      <View key={t.id}>
                        {approval(
                          t.id,
                          t.proposal,
                          history.find((h) => h.id === t.sid),
                        )}
                      </View>
                    ))
                  ) : (
                    <Text style={s.sub}>没有待确认的操作</Text>
                  ))}
                {taskView === 0 && (
                  <View style={history.length ? [s.card, s.group] : undefined}>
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
                            assistantName(h) +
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
                )}
              </>
            )}
            {tab === 3 && (
              <>
                <Resources
                  kind={
                    panel === "知识" || panel === "提示词" || panel === "文档"
                      ? panel
                      : undefined
                  }
                  choose={(k) => open(k ?? "")}
                  mode={mode}
                  promptId={promptId}
                  refresh={refresh}
                  attach={(r) => {
                    attach(r);
                    open("");
                    setTab(0);
                  }}
                />
                <View style={{ gap: 8 }}>
                  <Text style={s.section}>工具</Text>
                  <View style={[s.card, s.group]}>
                    <Row
                      icon={Wrench}
                      label="工具箱"
                      meta={tools.length + " 项可用"}
                      onPress={() => open("tools")}
                    />
                    <View style={s.divider} />
                    <Row
                      icon={ShieldCheck}
                      label="工具授权中心"
                      detail="手机权限、快捷指令与调用记录"
                      onPress={() => open("access")}
                    />
                  </View>
                </View>
              </>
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
                  gap: 4,
                  paddingVertical: 4,
                }}
                onPress={() => {
                  if (i === 2 && tab !== 2) viewTasks(tasks.length ? 1 : 0);
                  setTab(i);
                }}
              >
                <Glyph
                  size={22}
                  color={tab === i ? c.accent : c.muted}
                  strokeWidth={tab === i ? 2.15 : 1.65}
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
      {panel === "access" && <ToolCenter close={() => open("")} />}
      {(panel === "settings" || panel === "keys") && (
        <Settings
          showKeys={panel === "keys"}
          version={version}
          close={() => open("")}
          refresh={sync}
        />
      )}
      {panel === "mode" && (
        <Sheet title="切换助手" close={() => open("")}>
          <Text style={s.sub}>切换助手或权限会开启新会话。</Text>
          {onlyRead}
          {assistants}
          <Row
            icon={ShieldCheck}
            label="工具授权中心"
            onPress={() => open("access")}
          />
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
                      assistantName(h) +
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
          <Row
            icon={ShieldCheck}
            label="工具授权中心"
            onPress={() => open("access")}
          />
          {[...tools]
            .sort((a, b) => Number(isPhone(b.name)) - Number(isPhone(a.name)))
            .map((t) => (
              <Row
                key={t.name}
                icon={Wrench}
                label={isPhone(t.name) ? phoneTools[t.name][0] : t.name}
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
            下一条消息会把所选内容发给模型，最多发送前 24,000 个字符。
          </Text>
          <Button
            primary
            icon={ScanText}
            onPress={() => {
              open("文档");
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
