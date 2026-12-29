import { useState } from "react";
import { Alert, Text, Pressable, View, TextInput } from "react-native";
import { ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react-native";
import {
  agents,
  modes,
  approvals,
  type Mode,
  type Approval,
  type Work,
} from "../shared/agents";
import { resources, sessions, type Message } from "./storage";
import { icons, Logo, Row, s, c, Button, Answer } from "./ui";

export function Directory({
  pick,
  initial,
}: {
  initial: string;
  pick: (mode: Mode, prompt?: string) => void;
}) {
  const [query, search] = useState("");
  const [filter, select] = useState(initial);
  const personal = resources()
    .filter((r) => r.kind === "提示词" && r.enabled)
    .map((r) => ({
      mode: "chat" as Mode,
      id: r.id,
      name: r.title,
      detail: "个人提示词 · 关联知识库",
      group: "个人助手",
    }));
  const rows = [
    ...personal,
    ...modes.map((mode) => ({
      mode,
      id: mode,
      name: agents[mode][0],
      detail: agents[mode][1],
      group: mode === "chat" || mode === "team" ? "通用与协作" : "专业助手",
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
  const groups = ["个人助手", "通用与协作", "专业助手"];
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
      <TextInput
        style={s.field}
        value={query}
        onChangeText={search}
        placeholder="搜索助手、领域或能力"
        placeholderTextColor={c.muted}
        clearButtonMode="while-editing"
      />
      <View style={[s.row, { flexWrap: "wrap", gap: 6 }]}>
        {["全部", "最近使用", ...groups].map((g) => (
          <Chip
            key={g}
            selected={filter === g}
            label={g}
            onPress={() => select(g)}
          />
        ))}
      </View>
      {visible.every((g) => !g.items.length) && (
        <Text style={s.sub}>
          {filter === "个人助手"
            ? "在资源页添加并启用提示词，即可创建个人助手。"
            : "暂无匹配的助手"}
        </Text>
      )}
      {visible
        .filter((g) => g.items.length)
        .map(({ label, items }) => (
          <View key={label} style={{ gap: 7 }}>
            <Text style={s.h}>{label}</Text>
            <View style={[s.card, { gap: 0, paddingVertical: 6 }]}>
              {items.map((r) => (
                <Row
                  key={r.id}
                  label={r.name}
                  icon={icons[r.mode]}
                  detail={r.detail}
                  onPress={() =>
                    pick(r.mode, r.group === "个人助手" ? r.id : undefined)
                  }
                />
              ))}
            </View>
          </View>
        ))}
    </View>
  );
}
function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={{
        paddingHorizontal: 10,
        paddingVertical: 10,
        backgroundColor: selected ? c.mint : c.white,
        borderRadius: 12,
      }}
      onPress={onPress}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: "600",
          color: selected ? c.accent : c.muted,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function Welcome({
  mode,
  title,
  approval,
  setApproval,
  pick,
  fill,
  open,
  docs,
}: {
  mode: Mode;
  title: string;
  approval: Approval;
  setApproval: (a: Approval) => void;
  pick: (m: Mode) => void;
  fill: (t: string) => void;
  open: (group: string) => void;
  docs: () => void;
}) {
  const [, detail, , , first, second] = agents[mode];
  return (
    <View style={{ gap: 17, paddingTop: 18 }}>
      <View style={[s.row, { gap: 7 }]}>
        {(["chat", "team", "expert"] as const).map((key, i) => (
          <Chip
            key={key}
            selected={
              key === mode || (i === 2 && mode !== "chat" && mode !== "team")
            }
            label={i === 2 ? "领域专家 ⌄" : agents[key][0]}
            onPress={() => (i === 2 ? open("专业助手") : pick(key))}
          />
        ))}
      </View>
      <View style={{ gap: 9, paddingVertical: 6 }}>
        <Logo size={52} />
        <Text style={s.title}>{title}</Text>
        <Text style={s.sub}>
          {mode === "team"
            ? "描述目标和交付要求。需要批准的操作会在这里显示。"
            : detail}
        </Text>
      </View>
      {mode === "team" && (
        <View style={{ gap: 8 }}>
          <Text style={s.h}>批准模式</Text>
          <View style={[s.row, { flexWrap: "wrap", gap: 7 }]}>
            {(Object.keys(approvals) as Approval[]).map((a) => (
              <Chip
                key={a}
                selected={approval === a}
                label={approvals[a]}
                onPress={() =>
                  a === "BYPASS"
                    ? Alert.alert(
                        "完全放行？",
                        "本次会话将跳过普通工具审批。手机隐私、费用和系统授权仍需确认。",
                        [
                          { text: "取消", style: "cancel" },
                          { text: "确认", onPress: () => setApproval(a) },
                        ],
                      )
                    : setApproval(a)
                }
              />
            ))}
          </View>
        </View>
      )}
      <View style={{ gap: 9 }}>
        {[first, second].map((t) => (
          <Pressable key={t} style={[s.card, s.row]} onPress={() => fill(t)}>
            <Text style={[s.body, s.grow]}>{t}</Text>
            <ArrowUpRight size={17} color={c.muted} />
          </Pressable>
        ))}
      </View>
      {mode === "chat" && (
        <View style={s.row}>
          <Button onPress={() => open("个人助手")}>选择个人助手</Button>
          <Button onPress={docs}>知识库与文档</Button>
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
