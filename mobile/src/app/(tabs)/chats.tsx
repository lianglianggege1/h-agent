import { useState, Fragment } from 'react';
import { View, Text, TextInput, Alert } from 'react-native';
import { SquarePen, UsersRound, ChevronRight } from 'lucide-react-native';
import { router } from 'expo-router';
import { useStore } from '../../store';
import { problem, type Session } from '../../model';
import { s, c, Page, SessionRow, Tap, Empty } from '../../components/ui';
export default function Chats() {
  const { sessions, client } = useStore();
  const [search, setSearch] = useState('');
  const [older, setOlder] = useState<Session[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const all = [...new Map([...older, ...sessions].map((item) => [item.sessionId, item])).values()].sort(
    (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  );
  const filtered = all.filter((x) =>
    [x.title, x.agentDisplayName, x.lastUserMessage]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  async function more() {
    setLoading(true);
    try {
      const rows = await client!.history(page);
      setOlder([...older, ...rows]);
      setPage(rows.length === 30 ? page + 1 : 0);
    } catch (e) {
      Alert.alert('加载失败', problem(e));
    } finally {
      setLoading(false);
    }
  }
  return (
    <Page>
      <View style={s.between}>
        <Text style={s.title}>对话</Text>
        <Tap label="新对话" style={s.circle} onPress={() => router.push('/chat')}>
          <SquarePen color={c.purple} size={21} />
        </Tap>
      </View>
      <TextInput
        value={search}
        onChangeText={setSearch}
        style={s.field}
        placeholder="搜索已加载的会话"
        placeholderTextColor={c.muted}
        clearButtonMode="while-editing"
      />
      <Tap style={[s.row, s.card, { padding: 16 }]} onPress={() => router.push('/team')}>
        <UsersRound size={24} color={c.purple} />
        <View style={s.grow}>
          <Text style={s.label}>团队聊天</Text>
          <Text style={s.note}>团队群聊 · 与成员私聊</Text>
        </View>
        <ChevronRight color={c.muted} size={18} />
      </Tap>
      {filtered.length ? (
        <View style={s.card}>
          {filtered.map((item, i) => (
            <Fragment key={item.sessionId}>
              {i > 0 && <View style={s.line} />}
              <SessionRow item={item} />
            </Fragment>
          ))}
        </View>
      ) : (
        <Empty text={search ? '未找到匹配的会话' : '还没有对话，点击右上角开始。'} />
      )}
      {page > 0 && sessions.length === 30 && (
        <Tap disabled={loading} onPress={more} style={{ padding: 12, alignItems: 'center' }}>
          <Text style={s.link}>{loading ? '正在加载…' : '加载更早的会话'}</Text>
        </Tap>
      )}
    </Page>
  );
}
