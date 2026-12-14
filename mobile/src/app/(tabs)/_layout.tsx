import { Tabs } from 'expo-router';
import { House, Bot, MessagesSquare, ListChecks, UserRound } from 'lucide-react-native';
import { c } from '../../components/ui';
import { useStore } from '../../store';
export default function Navigation() {
  const { approvals } = useStore();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.purple,
        tabBarInactiveTintColor: c.muted,
        tabBarHideOnKeyboard: true,
        tabBarStyle: { borderTopColor: c.line },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      {(
        [
          ['index', '首页', House],
          ['chats', '对话', MessagesSquare],
          ['agents', '助手', Bot],
          ['tasks', '任务', ListChecks],
          ['me', '我的', UserRound],
        ] as const
      ).map(([name, title, Icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarBadge: name === 'tasks' && approvals.length ? approvals.length : undefined,
            tabBarIcon: ({ color, focused }) => (
              <Icon size={23} color={color} strokeWidth={focused ? 2.35 : 1.75} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
