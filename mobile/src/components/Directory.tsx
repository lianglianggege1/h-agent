import { TextInput, View, Text } from 'react-native';
import {
  Search,
  UsersRound,
  Network,
  Car,
  BookOpen,
  Feather,
  ClipboardList,
  Orbit,
  Moon,
  Landmark,
  Package,
  Sparkles,
  Compass,
  MessageCircle,
  Globe,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { s, c, Tap } from './ui';

const icons: Record<string, [LucideIcon, string, string]> = {
  personal: [Sparkles, '#6843CF', '#EEE8FF'],
  'standard-chat': [MessageCircle, '#4562DF', '#E8EEFF'],
  'harness-agent': [Network, '#037F71', '#DDF7EF'],
  'order-processing-assistant': [Package, '#B45B21', '#FFF0DB'],
  'plan-execution-assistant': [ClipboardList, '#4075CA', '#E4F2FF'],
  'a2a-remote-story': [Globe, '#087D99', '#DDF5FB'],
  'a2a-story-assistant': [Feather, '#AC487F', '#FFE6F2'],
  'story-chat-agent': [BookOpen, '#9951B4', '#F7E9FE'],
  'car-rental-assistant': [Car, '#267B54', '#E1F6E9'],
  'banker-agent': [Landmark, '#93631B', '#FFF2D3'],
  'evening-planner-agent': [Moon, '#5043AE', '#E9E7FF'],
  'export-assistant': [Compass, '#BC5051', '#FFE9E7'],
};
export function Avatar({ id }: { id?: string }) {
  const [Icon, color, backgroundColor] = icons[id || ''] ?? [Orbit, c.purple, c.pale];
  return (
    <View
      style={{
        width: 46,
        height: 46,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor,
      }}
    >
      <Icon size={23} color={color} strokeWidth={1.85} />
    </View>
  );
}
export function SearchBar({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <View
      style={[s.row, { backgroundColor: '#F2F3F8', borderRadius: 14, paddingHorizontal: 13, gap: 8 }]}
    >
      <Search size={18} color={c.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        style={[s.grow, { fontSize: 15, color: c.ink, height: 44 }]}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        placeholderTextColor={c.muted}
        clearButtonMode="while-editing"
        returnKeyType="search"
        autoCorrect={false}
      />
    </View>
  );
}
export function TeamRow() {
  return (
    <Tap onPress={() => router.push('/team')} style={[s.row, { paddingVertical: 10 }]}>
      <View style={[s.circle, { backgroundColor: c.purple, borderRadius: 16, width: 46, height: 46 }]}>
        <UsersRound size={23} color="white" />
      </View>
      <View style={[s.grow, { gap: 3 }]}>
        <Text style={s.label}>团队聊天</Text>
        <Text style={s.note}>群聊与成员私聊</Text>
      </View>
      <ChevronRight size={17} color={c.muted} />
    </Tap>
  );
}
