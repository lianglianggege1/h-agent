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
  Check,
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
import { SafeAreaView } from "react-native-safe-area-context";
import { Lexer, type Token } from "marked";
import { type Mode } from "./storage";

// Match the desktop workspace shell and resource surfaces.
export const c = {
  bg: "#FAF9F6",
  white: "#FFFEFA",
  ink: "#262720",
  muted: "#6E6C62",
  accent: "#A14932",
  bubble: "#F0EAE0",
  edge: "#DEDBD2",
  red: "#AD382F",
  pale: "#F1EFE9",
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
  pad: { padding: 18, paddingTop: 10, gap: 18 },
  card: {
    backgroundColor: c.white,
    padding: 16,
    borderRadius: 14,
    borderColor: c.edge,
    borderWidth: 1,
    gap: 10,
  },
  group: { paddingVertical: 3, gap: 0 },
  section: { fontSize: 14, color: c.muted, fontWeight: "500", marginLeft: 3 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: c.edge },
  title: { fontWeight: "700", fontSize: 26, letterSpacing: -0.6, color: c.ink },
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
    borderRadius: 10,
    backgroundColor: c.white,
  },
  icon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: c.pale,
    borderRadius: 11,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: c.pale,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 9,
  },
  head: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
});
export function Logo({ size = 48 }: { size?: number }) {
  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        backgroundColor: c.accent,
        borderRadius: size * 0.25,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        allowFontScaling={false}
        style={{
          color: "#F7F3EA",
          fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
          fontSize: size * 0.58,
          fontWeight: "700",
          includeFontPadding: false,
        }}
      >
        H
      </Text>
    </View>
  );
}
export function Icon({
  icon: Icon,
  label,
  onPress,
  active = false,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      hitSlop={2}
      disabled={disabled}
      accessibilityState={{ disabled }}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.icon,
        {
          backgroundColor: active ? c.accent : "transparent",
          opacity: disabled ? 0.4 : pressed ? 0.45 : 1,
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
  const ink = primary ? c.white : c.ink;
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
  meta,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  detail?: string;
  meta?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        {
          minHeight: 54,
          paddingVertical: 11,
          gap: 13,
          opacity: pressed ? 0.5 : 1,
        },
      ]}
    >
      <Icon size={20} color={c.ink} strokeWidth={1.7} />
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
      {!!meta && <Text style={s.sub}>{meta}</Text>}
      <ChevronRight color={c.muted} size={16} />
    </Pressable>
  );
}
export function Tabs({
  labels,
  value,
  select,
}: {
  labels: string[];
  value: number;
  select: (tab: number) => void;
}) {
  return (
    <View
      style={[
        s.row,
        { backgroundColor: c.pale, padding: 3, gap: 2, borderRadius: 12 },
      ]}
    >
      {labels.map((label, i) => (
        <Pressable
          key={i}
          accessibilityRole="tab"
          accessibilityState={{ selected: i === value }}
          style={{
            flex: 1,
            alignItems: "center",
            paddingVertical: 11,
            backgroundColor: i === value ? c.white : "transparent",
            borderRadius: 9,
          }}
          onPress={() => select(i)}
        >
          <Text
            style={[
              s.sub,
              {
                fontSize: 14,
                color: i === value ? c.accent : c.muted,
                fontWeight: i === value ? "600" : "400",
              },
            ]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
export function ChoiceMenu<T extends string>({
  title,
  value,
  items,
  select,
  close,
  children,
}: {
  title: string;
  value: T;
  items: readonly {
    id: T;
    title: string;
    detail?: string;
    icon?: LucideIcon;
  }[];
  select: (value: T) => void;
  close: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: "#26272055",
        }}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessibilityLabel="取消"
          accessibilityRole="button"
        />
        <SafeAreaView
          edges={["bottom", "left", "right"]}
          style={{
            backgroundColor: c.white,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            maxHeight: "90%",
          }}
        >
          <View style={s.head}>
            <Text style={[s.h, { fontSize: 18 }]}>{title}</Text>
            <Icon icon={X} label="关闭" onPress={close} />
          </View>
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
          >
            {items.map(({ id, title: label, icon: Glyph, detail }) => (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityState={{ checked: id === value }}
                style={({ pressed }) => [
                  s.row,
                  {
                    minHeight: 52,
                    paddingVertical: 12,
                    opacity: pressed ? 0.55 : 1,
                  },
                ]}
                onPress={() => select(id)}
              >
                {Glyph && (
                  <Glyph size={20} color={id === value ? c.accent : c.muted} />
                )}
                <View style={s.grow}>
                  <Text
                    style={[
                      s.body,
                      id === value && { color: c.accent, fontWeight: "600" },
                    ]}
                  >
                    {label}
                  </Text>
                  {!!detail && <Text style={s.sub}>{detail}</Text>}
                </View>
                {value === id && <Check size={20} color={c.accent} />}
              </Pressable>
            ))}
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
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
        <KeyboardAvoidingView behavior="padding" style={s.grow}>
          <View style={s.head}>
            <Text
              numberOfLines={1}
              style={[s.title, { fontSize: 21, flexShrink: 1 }]}
            >
              {title}
            </Text>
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
                color: c.pale,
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
