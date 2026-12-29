import { useState } from "react";
import { Alert, Text, Pressable, View, TextInput } from "react-native";
import {
  CornerDownLeft,
  ChevronDown,
  ChevronRight,
  Search,
  ShieldCheck,
  ListFilter,
} from "lucide-react-native";
import {
  agents,
  modes,
  approvals,
  type Mode,
  type Approval,
  type Work,
} from "../shared/agents";
import { resources, sessions, type Message } from "./storage";
import { ChoiceMenu, icons, Logo, Row, s, c, Button, Answer } from "./ui";

export function Directory({
  pick,
}: {
  pick: (mode: Mode, prompt?: string) => void;
}) {
  const [query, search] = useState("");
  const [filter, select] = useState("全部");
  const [filtering, show] = useState(false);
  const personal = resources()
    .filter((r) => r.kind === "提示词" && r.enabled)
    .map((r) => ({
      mode: "chat" as Mode,
      id: r.id,
      name: r.title,
      detail: "使用个人提示词和关联知识库",
      group: "个人助手",
    }));
  const rows = [
    ...personal,
    ...modes.map((mode) => ({
      mode,
      id: mode,
      name: agents[mode][0],
      detail: agents[mode][1],
      group: mode === "chat" || mode === "team" ? "通用与协作" : "领域专家",
    })),
  ].filter((a) =>
    [a.name, a.detail, agents[a.mode][2], agents[a.mode][3]]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const recent = Array.from(
    new Set(sessions().map((h) => h.promptId || h.mode)),
  ).flatMap((id) => rows.filter((a) => a.id === id));
  const groups = ["个人助手", "通用与协作", "领域专家"];
  const visible =
    filter === "最近使用"
      ? [{ label: filter, items: recent }]
      : groups
          .filter((g) => filter === "全部" || filter === g)
          .map((label) => ({
            label,
            items: rows.filter((r) => r.group === label),
          }));
  return (
    <View style={{ gap: 14 }}>
      <View style={s.row}>
        <View
          style={[
            s.field,
            s.row,
            s.grow,
            { paddingVertical: 0, minHeight: 44 },
          ]}
        >
          <Search size={17} color={c.muted} />
          <TextInput
            style={[s.grow, { fontSize: 15, color: c.ink, minHeight: 42 }]}
            value={query}
            onChangeText={search}
            placeholder="搜索助手或领域"
            placeholderTextColor={c.muted}
            clearButtonMode="while-editing"
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"筛选助手，当前为" + filter}
          style={[s.row, { gap: 5, minHeight: 44 }]}
          onPress={() => show(true)}
        >
          <ListFilter size={18} color={c.muted} />
          <Text style={s.sub}>{filter}</Text>
        </Pressable>
      </View>
      {filtering && (
        <ChoiceMenu
          title="筛选助手"
          value={filter}
          items={["全部", "最近使用", ...groups].map((id) => ({
            id,
            title: id,
          }))}
          select={(id) => {
            select(id);
            show(false);
          }}
          close={() => show(false)}
        />
      )}
      {visible.every((g) => !g.items.length) && (
        <Text style={s.sub}>
          {filter === "个人助手" && !personal.length
            ? "在「资源」中添加并启用提示词，即可创建个人助手。"
            : "暂无匹配的助手"}
        </Text>
      )}
      {visible
        .filter((g) => g.items.length)
        .map(({ label, items }) => (
          <View key={label} style={{ gap: 7 }}>
            <Text style={s.section}>{label}</Text>
            <View style={[s.card, s.group]}>
              {items.map((r, i) => (
                <View key={r.id}>
                  {i > 0 && <View style={s.divider} />}
                  <Row
                    label={r.name}
                    icon={icons[r.mode]}
                    detail={r.detail}
                    onPress={() =>
                      pick(r.mode, r.group === "个人助手" ? r.id : undefined)
                    }
                  />
                </View>
              ))}
            </View>
          </View>
        ))}
    </View>
  );
}
const approvalChoices = (Object.keys(approvals) as Approval[]).map((id) => ({
  id,
  title: approvals[id],
}));
const openings: Record<Mode, string> = {
  chat: "今天想聊什么？",
  team: "想一起完成什么？",
  expert: "你遇到了什么问题？",
  rental: "车辆出了什么状况？",
  story: "想写个怎样的故事？",
  bank: "模拟账户操作",
  plan: "想先规划哪件事？",
  evening: "今晚想怎么过？",
};
export function Welcome({
  mode,
  suggest,
  approval,
  setApproval,
  fill,
}: {
  mode: Mode;
  suggest: boolean;
  approval: Approval;
  setApproval: (a: Approval) => void;
  fill: (t: string) => void;
}) {
  const [, detail, , , first, second] = agents[mode];
  const [choosing, show] = useState(false);
  function choose(a: Approval) {
    show(false);
    if (a === "BYPASS") {
      Alert.alert(
        "完全放行？",
        "本次会话将跳过普通工具审批。手机隐私、费用和系统授权仍需确认。",
        [
          { text: "取消", style: "cancel" },
          { text: "确认", onPress: () => setApproval(a) },
        ],
      );
    } else setApproval(a);
  }
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 20 }}>
      <View style={[s.row, { gap: 9, marginBottom: 20 }]}>
        <Logo size={32} />
        <Text
          style={{
            fontSize: 17,
            color: c.ink,
            fontWeight: "600",
            letterSpacing: -0.4,
          }}
        >
          H Agent Local
        </Text>
      </View>
      <Text style={[s.title, { fontSize: 28, lineHeight: 39 }]}>
        {openings[mode]}
      </Text>
      {mode !== "chat" && (
        <Text style={[s.sub, { fontSize: 15, lineHeight: 23, marginTop: 6 }]}>
          {mode === "team"
            ? "说说目标和交付要求。需要你批准的操作会在这里显示。"
            : detail}
        </Text>
      )}
      {mode === "team" && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"批准模式，" + approvals[approval]}
            style={[s.row, { gap: 6, minHeight: 44, alignSelf: "flex-start" }]}
            onPress={() => show(true)}
          >
            <ShieldCheck size={16} color={c.accent} />
            <Text style={[s.small, { fontSize: 14 }]}>
              {approvals[approval]}
            </Text>
            <ChevronDown size={15} color={c.accent} />
          </Pressable>
          {choosing && (
            <ChoiceMenu
              title="批准模式"
              value={approval}
              items={approvalChoices}
              select={choose}
              close={() => show(false)}
            />
          )}
        </>
      )}
      {suggest && (
        <View style={{ marginTop: 24 }}>
          {[first, second].map((t) => (
            <View key={t}>
              <View style={s.divider} />
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [
                  s.row,
                  { paddingVertical: 15, opacity: pressed ? 0.5 : 1 },
                ]}
                onPress={() => fill(t)}
              >
                <Text
                  style={[
                    s.grow,
                    { color: c.ink, fontSize: 15, lineHeight: 23 },
                  ]}
                >
                  {t}
                </Text>
                <CornerDownLeft size={16} color={c.muted} />
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
function WorkItem({ work, busy }: { work: Work; busy: boolean }) {
  const [open, toggle] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Pressable style={s.row} onPress={() => toggle(!open)}>
        <Text style={[s.h, s.grow]}>{work.name}</Text>
        <Text style={[s.small, work.status === "failed" && { color: c.red }]}>
          {
            {
              pending: "待执行",
              running: busy ? "执行中" : "已中断",
              done: "已完成",
              failed: "未完成",
            }[work.status]
          }
        </Text>
        {open ? (
          <ChevronDown size={16} color={c.muted} />
        ) : (
          <ChevronRight size={16} color={c.muted} />
        )}
      </Pressable>
      {open && (
        <>
          <Text selectable style={s.sub}>
            {work.task}
          </Text>
          {!!work.result && <Answer text={work.result} />}
        </>
      )}
    </View>
  );
}
export function Activity({
  message,
  latest,
  resume,
}: {
  message: Message;
  latest: boolean;
  resume: (text: string) => void;
}) {
  const work = new Map<string, Work>();
  for (const step of message.steps)
    if (step.work) work.set(step.work.id, step.work);
  const plan = message.steps.findLast((s) => s.plan)?.plan;
  if (!work.size && !plan) return null;
  const busy = message.status === "busy";
  return (
    <View style={s.card}>
      <Text style={s.small}>
        {plan ? "执行计划 · 版本 " + plan.version : "分工与结果"}
      </Text>
      {plan && <Text style={s.body}>{plan.goal}</Text>}
      {(plan?.steps ?? Array.from(work.values())).map((w) => (
        <WorkItem key={w.id} work={w} busy={busy} />
      ))}
      {plan && latest && !busy && plan.state !== "done" && (
        <Button
          primary
          onPress={() => resume("继续执行计划（版本 " + plan.version + "）")}
        >
          {plan.state === "draft" ? "开始执行" : "继续执行"}
        </Button>
      )}
    </View>
  );
}
