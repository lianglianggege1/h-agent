import { Pressable, Text, View } from "react-native";
import { Cloud, Cpu, Waypoints } from "lucide-react-native";
import { c, s } from "./ui";
import type { Backend } from "../shared/qwen";

const options = [
  {
    id: "auto",
    title: "智能判断",
    label: "智能判断，由本机选择处理方式",
    icon: Waypoints,
  },
  { id: "local", title: "Qwen3-4B", label: "仅本机 Qwen3-4B", icon: Cpu },
  { id: "cloud", title: "MiniMax-M4", label: "仅云端 MiniMax-M4", icon: Cloud },
] as const;
export function ChatModelPicker({
  value,
  disabled,
  select,
}: {
  value: Backend;
  disabled: boolean;
  select: (next: Backend) => void;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        flexDirection: "row",
        gap: 3,
        backgroundColor: c.pale,
        borderRadius: 18,
        padding: 3,
      }}
    >
      {options.map(({ id, title, label, icon: Icon }) => {
        const active = id === value;
        const color = active ? c.accent : c.muted;
        return (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: active, disabled }}
            disabled={disabled}
            onPress={() => select(id)}
            style={({ pressed }) => ({
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 4,
              minHeight: 36,
              paddingHorizontal: 4,
              borderRadius: 15,
              backgroundColor: active ? c.white : "transparent",
              opacity: pressed ? 0.55 : 1,
            })}
          >
            <Icon size={14} color={color} />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                s.small,
                { color, fontWeight: active ? "700" : "500", flexShrink: 1 },
              ]}
            >
              {title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
