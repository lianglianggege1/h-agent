import { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { SquarePen } from 'lucide-react-native';
import { router } from 'expo-router';
import { useStore } from '../../store';
import { problem, stamp, type Session } from '../../model';
import { s, c, Page, Tap, Empty } from '../../components/ui';
import { Avatar, SearchBar, TeamRow } from '../../components/Directory';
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
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const week = new Date(today);
  week.setDate(week.getDate() - 6);
  const sections = ['今天', '过去一周', '更早'].map((label, index) => ({
    label,
    rows: filtered.filter((row) => {
      const date = new Date(row.updatedAt);
      return (date >= today ? 0 : date >= week ? 1 : 2) === index;
    }),
  }));
  return (
    <Page directory>
      <View style={s.between}>
        <Text style={s.title}>对话</Text>
        <Tap
          label="新对话"
          style={[s.circle, { backgroundColor: c.pale }]}
          onPress={() => router.push('/chat')}
        >
          <SquarePen color={c.purple} size={20} />
        </Tap>
      </View>
      <SearchBar value={search} onChange={setSearch} placeholder="搜索对话或助手" />
      {!search.trim() && <TeamRow />}
      {sections.map(
        ({ label, rows }) =>
          rows.length > 0 && (
            <View key={label}>
              <Text style={[s.note, { fontWeight: '600', marginVertical: 5 }]}>{label}</Text>
              {rows.map((item) => (
                <Tap
                  key={item.sessionId}
                  style={s.row}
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
                >
                  <Avatar id={item.agentId} />
                  <View
                    style={[
                      s.grow,
                      { gap: 4, paddingVertical: 14, borderBottomWidth: 0.5, borderColor: c.line },
                    ]}
                  >
                    <View style={s.between}>
                      <Text numberOfLines={1} style={[s.label, s.grow]}>
                        {item.title || item.lastUserMessage || '新对话'}
                      </Text>
                      <Text style={[s.note, { fontSize: 12 }]}>{stamp(item.updatedAt)}</Text>
                    </View>
                    <Text numberOfLines={1} style={s.note}>
                      {item.agentDisplayName || '个人助手'}
                      {item.lastUserMessage && item.lastUserMessage !== item.title
                        ? ' · ' + item.lastUserMessage
                        : ''}
                    </Text>
                  </View>
                </Tap>
              ))}
            </View>
          ),
      )}
      {!filtered.length && (
        <Empty text={search ? '已加载的对话中未找到匹配项' : '还没有对话，点击右上角开始。'} />
      )}
      {page > 0 && sessions.length === 30 && (
        <Tap disabled={loading} onPress={more} style={{ padding: 12, alignItems: 'center' }}>
          <Text style={s.link}>{loading ? '正在加载…' : '加载更早的会话'}</Text>
        </Tap>
      )}
    </Page>
  );
}
