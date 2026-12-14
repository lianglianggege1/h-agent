import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronRight, UsersRound } from 'lucide-react-native';
import { useStore } from '../../store';
import { problem, type Agent, type Prompt } from '../../model';
import { Page, s, c, Tap } from '../../components/ui';

import { Avatar, SearchBar } from '../../components/Directory';
const summaries: Record<string, string> = {
  'standard-chat': '日常问答、读文件和分析图片',
  'harness-agent': '拆解复杂任务，委派多个助手协作',
  'plan-execution-assistant': '制定计划并逐步执行',
  'order-processing-assistant': '查订单、跟进工单和售后',
  'a2a-remote-story': '创作、修订故事，生成配图并审稿',
  'a2a-story-assistant': '联合多位写作助手打磨故事',
  'banker-agent': '咨询银行业务',
  'car-rental-assistant': '租车咨询、拖车和紧急协助',
  'story-chat-agent': '从一个想法开始写故事',
  'evening-planner-agent': '安排晚间活动和行程',
};
export default function Agents() {
  const { client, sessions } = useStore();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('全部');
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

  const recent = [
    ...new Set(
      sessions
        .map((row) =>
          row.agentId === 'standard-chat' && prompts.some((p) => p.id === row.promptId)
            ? row.promptId
            : row.agentId,
        )
        .filter(Boolean),
    ),
  ];
  const matches = items.filter((a) =>
    [a.displayName, a.agentId, a.summary, a.domain, summaries[a.agentId], ...(a.tags ?? [])]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const groups = [
    { label: '个人助手', rows: matches.filter((a) => a.promptId !== undefined) },
    {
      label: '通用与协作',
      rows: matches.filter(
        (a) => a.promptId === undefined && ['standard-chat', 'harness-agent'].includes(a.agentId),
      ),
    },
    {
      label: '专业助手',
      rows: matches.filter((a) => !['standard-chat', 'harness-agent'].includes(a.agentId)),
    },
  ];
  const visible =
    filter === '最近使用'
      ? [
          {
            label: filter,
            rows: recent.flatMap((id) => matches.filter((a) => (a.promptId ?? a.agentId) === id)),
          },
        ]
      : groups.filter((g) => filter === '全部' || g.label === filter);
  return (
    <Page directory onRefresh={load}>
      <View style={s.between}>
        <Text style={s.title}>助手</Text>
        <Tap style={[s.row, { gap: 6, minHeight: 44 }]} onPress={() => router.push('/team')}>
          <UsersRound size={19} color={c.purple} />
          <Text style={s.link}>团队聊天</Text>
        </Tap>
      </View>
      <SearchBar value={query} onChange={setQuery} placeholder="搜索助手、领域或能力" />
      <View
        style={[
          s.row,
          {
            gap: 8,
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            borderBottomWidth: 1,
            borderColor: c.line,
          },
        ]}
      >
        {['全部', '最近使用', '个人助手', '专业助手'].map((tab) => (
          <Tap
            key={tab}
            onPress={() => setFilter(tab)}
            style={{
              paddingVertical: 11,
              borderBottomWidth: 2,
              borderColor: tab === filter ? c.purple : 'transparent',
            }}
          >
            <Text style={[s.link, { color: tab === filter ? c.purple : c.muted }]}>{tab}</Text>
          </Tap>
        ))}
      </View>
      {!!error && (
        <Tap onPress={load}>
          <Text style={{ color: c.red }}>{error} · 重试</Text>
        </Tap>
      )}
      {loading && !items.length && <ActivityIndicator color={c.purple} />}
      {visible.map(
        (g) =>
          g.rows.length > 0 && (
            <View key={g.label}>
              <Text style={[s.note, { fontWeight: '600', marginVertical: 6 }]}>
                {g.label} {g.rows.length}
              </Text>
              {g.rows.map((a) => (
                <Tap
                  key={a.promptId ?? a.agentId}
                  style={s.row}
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
                  <Avatar id={a.promptId !== undefined ? 'personal' : a.agentId} />
                  <View
                    style={[
                      s.row,
                      s.grow,
                      { paddingVertical: 14, borderBottomWidth: 0.5, borderColor: c.line },
                    ]}
                  >
                    <View style={[s.grow, { gap: 3 }]}>
                      <Text style={s.label}>{a.displayName}</Text>
                      <Text numberOfLines={2} style={s.note}>
                        {a.promptId !== undefined ? a.summary : summaries[a.agentId] || a.summary}
                      </Text>
                    </View>
                    <ChevronRight size={16} color="#A9AEC1" />
                  </View>
                </Tap>
              ))}
            </View>
          ),
      )}
      {!loading && !error && visible.every((g) => !g.rows.length) && (
        <Text style={s.note}>{query ? '没有找到匹配的助手' : '暂无记录'}</Text>
      )}
    </Page>
  );
}
