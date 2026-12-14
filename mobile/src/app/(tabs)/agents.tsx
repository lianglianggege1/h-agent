import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Text, View, TextInput, ScrollView } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Bot, ChevronRight, UsersRound, Network, Sparkles, RefreshCw } from 'lucide-react-native';
import { useStore } from '../../store';
import { problem, type Agent, type Prompt } from '../../model';
import { Page, s, c, Tap, Badge } from '../../components/ui';

export default function Agents() {
  const { client } = useStore();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState('全部');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const load = useCallback(() => {
    if (!client) return;
    const ticket = ++generation.current;
    setLoading(true);
    Promise.allSettled([client.agents(), client.prompts()]).then(([catalog, personal]) => {
      if (ticket !== generation.current) return;
      const errors = [];
      if (catalog.status === 'fulfilled') setAgents(catalog.value.filter((a) => a.enabled));
      else errors.push('助手目录 · ' + problem(catalog.reason));
      if (personal.status === 'fulfilled') setPrompts(personal.value);
      else errors.push('个人助手 · ' + problem(personal.reason));
      setError(errors.join('\n'));
      setLoading(false);
    });
  }, [client]);
  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        generation.current++;
      };
    }, [load]),
  );
  const items = [
    ...prompts.map((p) => ({
      agentId: 'standard-chat',
      displayName: p.name,
      summary: p.isDefault ? '默认提示词 · 关联知识库' : '个人提示词 · 关联知识库',
      domain: '个人',
      tags: [],
      runtimeType: 'STANDARD_STREAMING_CHAT',
      promptId: p.id,
    })),
    ...agents.map((a) => ({ ...a, promptId: undefined })),
  ];
  const domains = ['全部', ...new Set(items.map((a) => a.domain))];
  const filtered = items.filter(
    (a) =>
      (domain === '全部' || domain === a.domain) &&
      [a.displayName, a.agentId, a.summary, a.domain, ...(a.tags ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <Page>
      <View style={s.between}>
        <Text style={s.title}>助手</Text>
        <Tap style={s.circle} label="刷新助手" onPress={load}>
          {loading ? <ActivityIndicator color={c.purple} /> : <RefreshCw size={18} color={c.purple} />}
        </Tap>
      </View>
      <Tap
        onPress={() => router.push('/team')}
        style={[s.card, s.row, { backgroundColor: c.purple, padding: 18 }]}
      >
        <UsersRound size={26} color="white" />
        <View style={s.grow}>
          <Text style={[s.h2, { color: 'white' }]}>团队聊天</Text>
          <Text style={[s.note, { color: c.pale }]}>群聊、@ 成员或发起私聊</Text>
        </View>
        <ChevronRight color="white" size={20} />
      </Tap>
      <TextInput
        style={s.field}
        value={query}
        onChangeText={setQuery}
        placeholder="搜索名称、领域或能力"
        placeholderTextColor={c.muted}
        clearButtonMode="while-editing"
      />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {domains.map((d) => (
          <Tap
            key={d}
            onPress={() => setDomain(d)}
            style={{
              backgroundColor: domain === d ? c.purple : 'white',
              paddingHorizontal: 15,
              paddingVertical: 9,
              borderRadius: 20,
            }}
          >
            <Text style={[s.note, { color: domain === d ? 'white' : c.ink }]}>{d}</Text>
          </Tap>
        ))}
      </ScrollView>
      {!!error && <Text style={[s.note, { color: c.red }]}>{error}</Text>}
      <Text style={s.label}>
        {domain}助手 · {filtered.length}
      </Text>
      {!filtered.length && !loading && !error && <Text style={s.note}>没有匹配的助手</Text>}
      {filtered.map((a) => {
        const harness = a.runtimeType === 'HARNESS_STREAMING';
        return (
          <Tap
            key={a.promptId ?? a.agentId}
            style={[s.row, s.card, { padding: 16, alignItems: 'flex-start' }]}
            onPress={() =>
              router.push({
                pathname: '/chat',
                params: {
                  agentId: a.agentId,
                  name: a.displayName,
                  runtime: a.runtimeType,
                  promptId: a.promptId,
                  summary: a.summary,
                },
              })
            }
          >
            <Badge
              icon={a.promptId ? Sparkles : harness ? Network : Bot}
              color={harness ? c.mint : c.purple}
              bg={harness ? '#E0F8F0' : c.pale}
            />
            <View style={[s.grow, { gap: 5 }]}>
              <Text style={s.label}>{a.displayName}</Text>
              <Text style={s.note} numberOfLines={3}>
                {a.summary}
              </Text>
              <Text style={s.link}>{[a.domain, ...(a.tags ?? []).slice(0, 2)].join('  ·  ')}</Text>
            </View>
            <ChevronRight size={18} color={c.muted} />
          </Tap>
        );
      })}
    </Page>
  );
}
