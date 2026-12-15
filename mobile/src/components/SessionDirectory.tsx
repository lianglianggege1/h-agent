import { useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  Plus,
  SquarePen,
  TextQuote,
  Trash2,
  UsersRound,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { useStore } from '../store';
import { problem, sessionGroups, stamp, type Session } from '../model';
import { s, c, Page, Tap, Empty } from './ui';
import { Avatar, SearchBar } from './Directory';
import { ChatMenu } from './ChatMenu';
import type { Section } from './ChatSettings';

function Shortcuts() {
  const { demo } = useStore();
  const [section, setSection] = useState<Section>();
  const actions = [
    ['团队聊天', UsersRound, c.purple, c.pale, () => router.push('/team')],
    ['文档画布', FilePenLine, '#3667CB', '#E9F0FF', () => router.push('/canvases')],
    ['知识库', BookOpen, c.mint, '#DFF7EF', () => setSection('知识库')],
    ['提示词', TextQuote, '#AE641A', '#FFF1DD', () => setSection('提示词管理')],
  ] as const;
  return (
    <>
      <View style={[s.between, { paddingVertical: 6, marginHorizontal: -6 }]}>
        {actions.map(([label, Icon, color, backgroundColor, open]) => (
          <Tap
            key={label}
            label={label}
            style={[s.grow, { alignItems: 'center', gap: 6 }]}
            onPress={() =>
              demo && label !== '团队聊天'
                ? Alert.alert('请先登录', '登录个人服务后即可使用' + label + '。')
                : open()
            }
          >
            <View style={[s.circle, { borderRadius: 15, backgroundColor }]}>
              <Icon color={color} size={22} strokeWidth={1.9} />
            </View>
            <Text style={[s.note, { color: c.ink, fontWeight: '500' }]}>{label}</Text>
          </Tap>
        ))}
      </View>
      {section && <ChatMenu section={section} close={() => setSection(undefined)} />}
    </>
  );
}

export function SessionDirectory({ canvas = false }: { canvas?: boolean }) {
  const { sessions, client, demo, refresh } = useStore();
  const [search, setSearch] = useState('');
  const [older, setOlder] = useState<Session[]>([]);
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<string>();
  const [managing, setManaging] = useState(false);
  const groups = sessionGroups(sessions, older, search, canvas);
  function resetPages() {
    setOlder([]);
    setPage(1);
  }
  async function run(key: string, action: () => Promise<void>) {
    if (pending) return;
    setPending(key);
    try {
      await action();
    } catch (e) {
      Alert.alert('操作失败', problem(e));
    } finally {
      setPending(undefined);
    }
  }
  function open(row?: Session) {
    if (!row && !canvas) return router.push('/chat');
    void run(row?.sessionId ?? 'new', async () => {
      const item = !row
        ? await client!.create('standard-chat')
        : demo
          ? row
          : (await client!.activate(row.sessionId)).session;
      router.push({
        pathname: '/chat',
        params: {
          id: item.sessionId,
          title: item.title,
          agentId: item.agentId,
          name: item.agentDisplayName,
          runtime: item.runtimeType,
          promptId: item.promptId?.toString(),
          canvas: canvas ? 'open' : undefined,
        },
      });
    });
  }
  function remove(row: Session) {
    Alert.alert(
      '永久删除对话？',
      '「' + (row.title || '新对话') + '」的消息和附件将一并删除，无法恢复。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '永久删除',
          style: 'destructive',
          onPress: () =>
            run(row.sessionId, async () => {
              await client!.deleteSession(row.sessionId);
              resetPages();
              await refresh();
            }),
        },
      ],
    );
  }
  return (
    <Page directory onRefresh={resetPages}>
      <View style={s.between}>
        <View style={[s.row, { gap: 4 }]}>
          {canvas && (
            <Tap
              label="返回对话"
              style={[s.circle, { marginLeft: -12 }]}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/chats'))}
            >
              <ChevronLeft size={25} color={c.ink} />
            </Tap>
          )}
          <Text style={s.title}>{canvas ? '文档画布' : '对话'}</Text>
        </View>
        <Tap disabled={!!pending} style={[s.row, { gap: 6, minHeight: 44 }]} onPress={() => open()}>
          {pending === 'new' ? (
            <ActivityIndicator color={c.purple} />
          ) : canvas ? (
            <Plus size={19} color={c.purple} />
          ) : (
            <SquarePen color={c.purple} size={19} />
          )}
          <Text style={s.link}>{canvas ? '新建画布' : '新对话'}</Text>
        </Tap>
      </View>
      <SearchBar value={search} onChange={setSearch} placeholder="搜索对话或助手" />
      {canvas ? (
        <Text style={s.note}>选择对话，打开对应的画布和文档处理任务。</Text>
      ) : (
        !search.trim() && <Shortcuts />
      )}
      {groups.map(({ label, rows }, index) => (
        <View key={label}>
          <View style={[s.between, { minHeight: 36 }]}>
            <Text style={[s.note, { fontWeight: '600' }]}>{label}</Text>
            {!canvas && !demo && index === 0 && (
              <Tap
                style={{ paddingVertical: 10, paddingLeft: 20 }}
                onPress={() => setManaging(!managing)}
              >
                <Text style={[s.link, { fontSize: 13, color: managing ? c.purple : c.muted }]}>
                  {managing ? '完成' : '管理'}
                </Text>
              </Tap>
            )}
          </View>
          {rows.map((item) => (
            <Tap
              key={item.sessionId}
              style={s.row}
              label={
                (managing ? '删除' : '') +
                (item.title || item.lastUserMessage || '新对话') +
                '，' +
                item.agentDisplayName
              }
              disabled={pending === item.sessionId}
              onPress={() => (managing ? remove(item) : open(item))}
            >
              <Avatar id={item.agentId} />
              <View
                style={[
                  s.grow,
                  s.row,
                  {
                    paddingVertical: 13,
                    borderBottomWidth: 0.5,
                    borderColor: c.line,
                  },
                ]}
              >
                <View style={[s.grow, { gap: 4 }]}>
                  <View style={s.between}>
                    <Text numberOfLines={1} style={[s.label, s.grow]}>
                      {item.title || item.lastUserMessage || '新对话'}
                    </Text>
                    {!managing && !canvas && (
                      <Text style={[s.note, { fontSize: 12 }]}>{stamp(item.updatedAt)}</Text>
                    )}
                  </View>
                  <Text numberOfLines={1} style={s.note}>
                    {item.agentDisplayName || '个人助手'}
                    {item.lastUserMessage && item.lastUserMessage !== item.title
                      ? ' · ' + item.lastUserMessage
                      : ''}
                  </Text>
                </View>
                {pending === item.sessionId ? (
                  <ActivityIndicator color={c.purple} />
                ) : managing ? (
                  <Trash2 size={18} color={c.red} />
                ) : (
                  canvas && <ChevronRight size={17} color={c.muted} />
                )}
              </View>
            </Tap>
          ))}
        </View>
      ))}
      {!groups.length && (
        <Empty
          text={
            search
              ? '已加载的对话中未找到匹配项'
              : canvas
                ? '暂无可打开的对话，点击右上角新建画布。'
                : '还没有对话，点击右上角开始。'
          }
        />
      )}
      {page > 0 && sessions.length === 30 && (
        <Tap
          disabled={!!pending}
          onPress={() =>
            void run('more', async () => {
              const rows = await client!.history(page);
              setOlder([...older, ...rows]);
              setPage(rows.length === 30 ? page + 1 : 0);
            })
          }
          style={{ padding: 12, alignItems: 'center' }}
        >
          <Text style={s.link}>{pending === 'more' ? '正在加载…' : '加载更早的会话'}</Text>
        </Tap>
      )}
    </Page>
  );
}
