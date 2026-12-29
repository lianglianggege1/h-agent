import { type ReactNode } from "react";
import {
  Text,
  View,
  Pressable,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Modal,
  Platform,
} from "react-native";
import {
  X,
  ChevronRight,
  Sparkles,
  Car,
  Landmark,
  Moon,
  Waypoints,
  PenTool,
  ListChecks,
  Compass,
  type LucideIcon,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { Lexer, type Token } from "marked";
import { type Mode } from "./storage";
import Svg, { Path } from "react-native-svg";

export const c = {
  bg: "#F6F7FB",
  white: "#FFFFFF",
  ink: "#191C32",
  muted: "#69708A",
  accent: "#5549D8",
  mint: "#EDEBFF",
  edge: "#EBEDF5",
  red: "#A3362B",
  pale: "#F0EFFB",
};
export const icons: Record<Mode, LucideIcon> = {
  rental: Car,
  bank: Landmark,
  evening: Moon,
  chat: Sparkles,
  team: Waypoints,
  expert: Compass,
  story: PenTool,
  plan: ListChecks,
};
export const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: c.bg },
  grow: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  spread: {
    justifyContent: "space-between",
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  pad: { padding: 18, gap: 14 },
  card: {
    backgroundColor: c.white,
    padding: 16,
    borderRadius: 20,
    borderColor: c.edge,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  title: { fontWeight: "700", fontSize: 25, letterSpacing: -0.6, color: c.ink },
  h: { fontWeight: "600", fontSize: 16, color: c.ink, lineHeight: 23 },
  body: { fontSize: 16, color: c.ink, lineHeight: 25 },
  sub: { fontSize: 13, color: c.muted, lineHeight: 20 },
  small: { fontSize: 12, color: c.accent, fontWeight: "600" },
  field: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: c.ink,
    borderWidth: 1,
    borderColor: c.edge,
    borderRadius: 14,
    backgroundColor: "white",
  },
  icon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.pale,
    borderRadius: 16,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: c.pale,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 24,
  },
  head: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
});
export function Logo({ size = 48 }: { size?: number }) {
  return (
    <LinearGradient
      colors={["#9184FF", "#5549D8", "#372AAC"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        height: size,
        width: size,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: size * 0.32,
      }}
    >
      <Svg width={size * 0.78} height={size * 0.78} viewBox="0 0 60 60">
        <Path
          d="M13 16v28M47 16v28M13 34C25 34 35 26 47 26"
          stroke="white"
          strokeWidth={7}
          strokeLinecap="round"
        />
        <Path
          d="M30 5 Q31 14 40 15 Q31 16 30 25 Q29 16 20 15 Q29 14 30 5"
          fill="#D7FF97"
        />
      </Svg>
    </LinearGradient>
  );
}
export function Icon({
  icon: Icon,
  label,
  onPress,
  active = false,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      hitSlop={3}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.icon,
        {
          backgroundColor: active ? c.accent : "transparent",
          opacity: pressed ? 0.45 : 1,
        },
      ]}
    >
      <Icon size={22} color={active ? "white" : c.ink} />
    </Pressable>
  );
}
export function Button({
  children,
  onPress,
  primary = false,
  disabled = false,
  icon: Icon,
}: {
  children: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  icon?: LucideIcon;
}) {
  const ink = primary ? c.white : c.accent;
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.pill,
        {
          backgroundColor: primary ? c.accent : c.pale,
          opacity: disabled ? 0.45 : pressed ? 0.6 : 1,
        },
      ]}
    >
      {Icon && <Icon size={16} color={ink} />}
      <Text style={{ color: ink, fontSize: 14, fontWeight: "600" }}>
        {children}
      </Text>
    </Pressable>
  );
}
export function Row({
  icon: Icon,
  label,
  detail,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  detail?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        { paddingVertical: 9, opacity: pressed ? 0.5 : 1 },
      ]}
    >
      <View style={s.icon}>
        <Icon size={21} color={c.accent} />
      </View>
      <View style={s.grow}>
        <Text style={s.h} numberOfLines={1}>
          {label}
        </Text>
        {!!detail && (
          <Text style={s.sub} numberOfLines={2}>
            {detail}
          </Text>
        )}
      </View>
      <ChevronRight color={c.muted} size={17} />
    </Pressable>
  );
}
export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      presentationStyle="pageSheet"
      animationType="slide"
      onRequestClose={close}
    >
      <SafeAreaView
        style={s.fill}
        edges={
          Platform.OS === "android"
            ? ["top", "left", "right", "bottom"]
            : ["bottom", "left", "right"]
        }
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={s.grow}
        >
          <View style={s.head}>
            <Text style={[s.title, { fontSize: 21 }]}>{title}</Text>
            <Icon icon={X} onPress={close} label="关闭" />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.pad}
          >
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
function inline(tokens: Token[]): ReactNode {
  return tokens.map((t, i) => {
    const value =
      "tokens" in t && t.tokens
        ? inline(t.tokens)
        : "text" in t
          ? t.text
          : t.raw;
    return (
      <Text
        key={i}
        style={{
          fontWeight: t.type === "strong" ? "700" : "normal",
          fontStyle: t.type === "em" ? "italic" : "normal",
          backgroundColor: t.type === "codespan" ? c.pale : undefined,
        }}
      >
        {t.type === "br" ? "\n" : value}
      </Text>
    );
  });
}
export function Answer({
  text,
  renderChart,
}: {
  text: string;
  renderChart?: (text: string, i: number) => ReactNode;
}) {
  let tokens: Token[];
  try {
    tokens = Lexer.lex(text);
  } catch {
    return (
      <Text selectable style={s.body}>
        {text}
      </Text>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {tokens.map((t, i) => {
        if (t.type === "space") return null;
        if (t.type === "list")
          return (
            <View key={i} style={{ gap: 6 }}>
              {t.items.map((item: { tokens: Token[] }, j: number) => (
                <Text selectable key={j} style={s.body}>
                  {t.ordered ? j + 1 + ". " : "•  "}
                  {inline(item.tokens)}
                </Text>
              ))}
            </View>
          );
        if (t.type === "table")
          return (
            <ScrollView key={i} horizontal>
              <View>
                {[t.header, ...t.rows].map((row, j) => (
                  <View
                    key={j}
                    style={{
                      flexDirection: "row",
                      backgroundColor: j ? c.white : c.pale,
                    }}
                  >
                    {row.map((cell: { text: string }, k: number) => (
                      <Text
                        selectable
                        key={k}
                        style={{
                          padding: 8,
                          width: 132,
                          borderWidth: 0.5,
                          borderColor: c.edge,
                          color: c.ink,
                        }}
                      >
                        {cell.text}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          );
        if (
          t.type === "code" &&
          /^echarts?$/i.test(t.lang ?? "") &&
          renderChart
        ) {
          const chart = renderChart(t.text, i);
          if (chart) return chart;
        }
        if (t.type === "code")
          return (
            <Text
              key={i}
              selectable
              style={{
                padding: 12,
                backgroundColor: c.ink,
                color: c.mint,
                fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
                fontSize: 13,
              }}
            >
              {t.text}
            </Text>
          );
        return (
          <Text
            selectable
            key={i}
            style={t.type === "heading" ? [s.h, { fontSize: 19 }] : s.body}
          >
            {"tokens" in t && t.tokens ? inline(t.tokens) : t.raw.trim()}
          </Text>
        );
      })}
    </View>
  );
}
