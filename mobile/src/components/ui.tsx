import { useState, type ReactNode } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  RefreshControl,
  Image,
  type ViewStyle,
  type StyleProp,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  ArrowUpRight,
  ChevronRight,
  FileText,
  Clapperboard,
  Clock3,
  MessageSquare,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react-native';
import { useStore } from '../store';
import { kinds, stamp, status, group, type Approval, type Task, type Session } from '../model';

export const c = {
  base: '#F6F7FB',
  ink: '#191C32',
  muted: '#69708A',
  line: '#EBEDF5',
  purple: '#5549D8',
  pale: '#EDEBFF',
  mint: '#097D67',
  amber: '#A75A13',
  red: '#B13A4C',
};
export const s = StyleSheet.create({
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pad: { paddingHorizontal: 21, paddingTop: 14, paddingBottom: 32, gap: 17 },
  title: { fontSize: 29, lineHeight: 38, fontWeight: '700', letterSpacing: -0.8, color: c.ink },
  h2: { fontSize: 18, lineHeight: 26, fontWeight: '700', color: c.ink },
  label: { fontSize: 16, fontWeight: '600', color: c.ink, lineHeight: 23 },
  text: { fontSize: 16, lineHeight: 25, color: c.ink },
  note: { fontSize: 13, lineHeight: 20, color: c.muted },
  link: { fontSize: 14, color: c.purple, fontWeight: '600' },
  card: {
    backgroundColor: 'white',
    borderRadius: 21,
    borderWidth: 1,
    borderColor: c.line,
    overflow: 'hidden',
  },
  field: {
    backgroundColor: 'white',
    paddingHorizontal: 16,
    minHeight: 52,
    fontSize: 16,
    color: c.ink,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E3E5F0',
  },
  btn: {
    borderRadius: 16,
    backgroundColor: c.purple,
    minHeight: 50,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
  },
  circle: {
    height: 44,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: 'white',
  },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: '#DFE2EB', marginLeft: 66 },
  block: { gap: 11 },
});
export function Tap({
  children,
  style,
  onPress,
  label,
  disabled,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [style, { opacity: disabled ? 0.45 : pressed ? 0.66 : 1 }]}
    >
      {children}
    </Pressable>
  );
}
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <Image
      source={require('../../assets/icon.png')}
      style={{ height: size, width: size, borderRadius: size * 0.31 }}
    />
  );
}
export function Badge({
  icon: Icon,
  color = c.purple,
  bg = c.pale,
}: {
  icon: LucideIcon;
  color?: string;
  bg?: string;
}) {
  return (
    <View style={[s.circle, { height: 39, width: 39, borderRadius: 14, backgroundColor: bg }]}>
      <Icon size={20} color={color} strokeWidth={1.8} />
    </View>
  );
}
export function Page({
  children,
  directory = false,
  onRefresh,
}: {
  children: ReactNode;
  directory?: boolean;
  onRefresh?: () => void;
}) {
  const { refresh, error, busy, demo } = useStore();
  return (
    <SafeAreaView
      style={[s.grow, { backgroundColor: directory ? 'white' : c.base }]}
      edges={['top', 'right', 'left']}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          s.pad,
          directory && { gap: 12, paddingHorizontal: 19, paddingBottom: 48 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={busy}
            onRefresh={() => {
              void refresh();
              onRefresh?.();
            }}
            tintColor={c.purple}
          />
        }
      >
        {demo && (
          <Text style={[s.note, { color: c.purple, textAlign: 'center' }]}>
            本地体验 · 示例数据不会上传
          </Text>
        )}
        {error && (
          <Tap onPress={refresh}>
            <Text style={[s.note, { color: c.red }]}>{error}，点此重试</Text>
          </Tap>
        )}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
export function Section({
  title,
  more,
  children,
}: {
  title: string;
  more?: () => void;
  children: ReactNode;
}) {
  return (
    <View style={s.block}>
      <View style={s.between}>
        <Text style={s.h2}>{title}</Text>
        {more && (
          <Tap onPress={more} style={[s.row, { gap: 1, minHeight: 38 }]}>
            <Text style={s.note}>全部</Text>
            <ChevronRight size={15} color={c.muted} />
          </Tap>
        )}
      </View>
      {children}
    </View>
  );
}
export function Empty({ text }: { text: string }) {
  const { busy } = useStore();
  return (
    <View style={[s.card, { alignItems: 'center', padding: 26 }]}>
      {busy ? <ActivityIndicator color={c.purple} /> : <Text style={s.note}>{text}</Text>}
    </View>
  );
}
export function openChat(id: string, title: string) {
  router.push({ pathname: '/chat', params: { id, title } });
}
export function SessionRow({ item }: { item: Session }) {
  return (
    <Tap
      onPress={() =>
        router.push({
          pathname: '/chat',
          params: {
            id: item.sessionId,
            title: item.title,
            agentId: item.agentId,
            name: item.agentDisplayName,
            runtime: item.runtimeType,
          },
        })
      }
      style={[s.row, { padding: 15 }]}
    >
      <Badge icon={MessageSquare} bg="#F2F3FA" color="#656D90" />
      <View style={[s.grow, { gap: 3 }]}>
        <Text numberOfLines={1} style={s.label}>
          {item.title || item.lastUserMessage || '新对话'}
        </Text>
        <Text numberOfLines={1} style={s.note}>
          {item.agentDisplayName || '个人助手'}
        </Text>
      </View>
      <Text style={s.note}>{stamp(item.updatedAt)}</Text>
    </Tap>
  );
}
export function ApprovalRow({ item }: { item: Approval }) {
  return (
    <Tap onPress={() => openChat(item.sessionId, '操作审批')} style={[s.row, { padding: 16 }]}>
      <Badge icon={ShieldCheck} color={c.amber} bg="#FFF0DA" />
      <View style={[s.grow, { gap: 4 }]}>
        <Text style={[s.note, { color: c.amber, fontWeight: '600' }]}>
          等待批准 · {item.actions.length} 项操作
        </Text>
        <Text style={s.label} numberOfLines={2}>
          {item.actions[0]?.summary || '查看工具请求'}
        </Text>
      </View>
      <ArrowUpRight color={c.amber} size={20} />
    </Tap>
  );
}
export function TaskRow({ item }: { item: Task }) {
  const [open, set] = useState(false);
  const Icon = { DOCUMENT: FileText, VIDEO: Clapperboard, AUTOMATION: Clock3 }[item.kind];
  const state = group(item.status);
  const color = { 已完成: c.mint, 待确认: c.amber, 进行中: c.purple, 其他: c.muted }[state];
  return (
    <View>
      <Tap onPress={() => set(!open)} style={[s.row, { padding: 15 }]}>
        <Badge icon={Icon} color={color} bg={color + '12'} />
        <View style={[s.grow, { gap: 2 }]}>
          <Text style={s.label} numberOfLines={open ? undefined : 1}>
            {item.title}
          </Text>
          <Text style={s.note}>
            {kinds[item.kind]} · {stamp(item.createdAt)}
          </Text>
        </View>
        <Text style={[s.note, { color, fontWeight: '600' }]}>{status(item.status)}</Text>
        <ChevronRight
          color={c.muted}
          size={15}
          style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}
        />
      </Tap>
      {open && (
        <View style={{ paddingHorizontal: 18, paddingBottom: 16, gap: 10 }}>
          <Text selectable style={s.note}>
            {item.failure || item.output || '创建于 ' + new Date(item.createdAt).toLocaleString()}
          </Text>
          {item.sessionId && (
            <Tap onPress={() => openChat(item.sessionId!, item.title)} style={{ paddingVertical: 8 }}>
              <Text style={s.link}>查看关联对话 →</Text>
            </Tap>
          )}
        </View>
      )}
    </View>
  );
}
