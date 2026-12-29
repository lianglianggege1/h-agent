import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  ChevronDown,
  Cloud,
  Cpu,
  Settings2,
  Waypoints,
} from "lucide-react-native";
import { c, s, ChoiceMenu, Row } from "./ui";
import type { Backend } from "../shared/qwen";

const options = [
  {
    id: "auto",
    title: "智能判断",
    detail: "由本机 Qwen 决定是否交给 MiniMax 处理",
    icon: Waypoints,
  },
  { id: "local", title: "Qwen3-4B", detail: "仅用本机模型回答", icon: Cpu },
  {
    id: "cloud",
    title: "MiniMax-M4",
    detail: "通过网络发送给云端模型",
    icon: Cloud,
  },
] as const;

export function ChatModelPicker({
  value,
  disabled,
  select,
  settings,
}: {
  value: Backend;
  disabled: boolean;
  select: (next: Backend) => void;
  settings: () => void;
}) {
  const [visible, show] = useState(false);
  const { title, icon: Glyph } = options.find((o) => o.id === value)!;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"选择模型，当前为" + title}
        disabled={disabled}
        onPress={() => show(true)}
        style={({ pressed }) => [
          s.row,
          {
            minHeight: 42,
            flexShrink: 1,
            gap: 6,
            opacity: disabled || pressed ? 0.5 : 1,
          },
        ]}
      >
        <Glyph size={16} color={c.muted} />
        <Text
          style={[
            s.sub,
            { fontSize: 14, fontWeight: "500", color: c.ink, flexShrink: 1 },
          ]}
          numberOfLines={1}
        >
          {title}
        </Text>
        <ChevronDown size={14} color={c.muted} />
      </Pressable>
      {visible && (
        <ChoiceMenu
          title="对话模型"
          items={options}
          value={value}
          close={() => show(false)}
          select={(v) => {
            show(false);
            select(v);
          }}
        >
          <View style={s.divider} />
          <Row
            label="模型设置"
            icon={Settings2}
            onPress={() => {
              show(false);
              settings();
            }}
          />
        </ChoiceMenu>
      )}
    </>
  );
}
