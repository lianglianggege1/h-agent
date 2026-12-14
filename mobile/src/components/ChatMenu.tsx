import { useEffect, useState } from 'react';
import { Alert, Text, View, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useStore } from '../store';
import { problem, type Session, type Prompt } from '../model';
import { s, c, Tap } from './ui';
import { ChatSettings, type Section } from './ChatSettings';
import { Avatar } from './Directory';

export function ChatMenu({
  id,
  agentId,
  sync,
  dirty,
  promptId,
  close,
  onDocuments,
}: {
  id?: string;
  agentId: string;
  sync?: () => void;
  dirty: boolean;
  promptId?: number | null;
  close: () => void;
  onDocuments?: () => void;
}) {
  const standard = agentId === 'standard-chat';
  const [section, setSection] = useState<Section>();
  const { client, sessions, refresh, demo } = useStore();
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [busy, setBusy] = useState(false);
  const [older, setOlder] = useState<Session[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(sessions.length >= 30);
  useEffect(() => {
    if (standard)
      void client
        ?.prompts()
        .then(setPrompts)
        .catch((e) => Alert.alert('无法加载提示词', problem(e)));
  }, [client, standard]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('操作失败', problem(e));
    } finally {
      setBusy(false);
    }
  }
  function switchChat(fn: () => Promise<void>) {
    if (!dirty) return void run(fn);
    Alert.alert('切换会话？', '当前未发送的草稿和附件选择将丢失。', [
      { text: '取消', style: 'cancel' },
      { text: '切换', onPress: () => void run(fn) },
    ]);
  }
  function open(row: Session) {
    close();
    router.replace({
      pathname: '/chat',
      params: {
        id: row.sessionId,
        title: row.title,
        agentId: row.agentId,
        name: row.agentDisplayName,
        runtime: row.runtimeType,
        promptId: row.promptId?.toString(),
      },
    });
  }
  function remove(row: Session) {
    Alert.alert('永久删除会话？', '「' + row.title + '」的消息和附件将一并删除，无法恢复。', [
      { text: '取消', style: 'cancel' },
      {
        text: '永久删除',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await client!.deleteSession(row.sessionId);
            close();
            if (row.sessionId === id) router.replace('/chats');
            await refresh();
          }),
      },
    ]);
  }
  return (
    <SafeAreaView style={[s.grow, { paddingHorizontal: 20 }]}>
      {section ? (
        <ChatSettings
          section={section}
          back={() => setSection(undefined)}
          agentId={agentId}
          prompts={prompts}
          update={setPrompts}
        />
      ) : (
        <>
          <View style={[s.between, { paddingVertical: 16 }]}>
            <Tap disabled={busy} onPress={close}>
              <Text style={s.link}>关闭</Text>
            </Tap>
            <Text style={s.label}>对话</Text>
            <Tap
              disabled={busy}
              onPress={() => {
                close();
                router.push('/agents');
              }}
            >
              <Text style={s.link}>新会话</Text>
            </Tap>
          </View>
          <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 32 }}>
            {onDocuments && (
              <Tap disabled={busy} style={[s.card, { padding: 18 }]} onPress={onDocuments}>
                <Text style={s.link}>文档画布与处理任务</Text>
                <Text style={s.note}>编辑、引用选区、审校和导出 Word</Text>
              </Tap>
            )}
            <View style={s.between}>
              <Tap
                disabled={!sync || busy}
                onPress={() => {
                  close();
                  sync?.();
                }}
                style={{ paddingVertical: 12 }}
              >
                <Text style={s.link}>同步会话</Text>
              </Tap>
              {!demo &&
                (standard ? (['知识库', '提示词管理'] as const) : (['助手拓扑'] as const)).map(
                  (label) => (
                    <Tap
                      key={label}
                      disabled={busy}
                      style={{ paddingVertical: 12 }}
                      onPress={() => setSection(label)}
                    >
                      <Text style={s.link}>{label}</Text>
                    </Tap>
                  ),
                )}
            </View>
            {standard && prompts.length > 0 && (
              <>
                <Text style={s.note}>切换提示词会新建会话</Text>
                {prompts.map((p) => (
                  <Tap
                    key={p.id}
                    disabled={busy}
                    style={[s.between, { minHeight: 40 }]}
                    onPress={() =>
                      switchChat(async () => {
                        open(await client!.create('standard-chat', p.id, undefined, id));
                      })
                    }
                  >
                    <Text style={s.label}>{p.name}</Text>
                    <Text style={s.link}>{promptId === p.id ? '当前' : p.isDefault ? '默认' : ''}</Text>
                  </Tap>
                ))}
              </>
            )}
            <Text style={s.note}>历史会话</Text>
            {Array.from(
              new Map([...sessions, ...older].map((row) => [row.sessionId, row])).values(),
            ).map((row) => (
              <View key={row.sessionId} style={[s.row, { gap: 8 }]}>
                <Tap
                  disabled={busy}
                  style={[s.row, s.grow, { gap: 12 }]}
                  onPress={() =>
                    row.sessionId === id
                      ? close()
                      : switchChat(async () =>
                          open(demo ? row : (await client!.activate(row.sessionId, id)).session),
                        )
                  }
                >
                  <Avatar id={row.agentId} />
                  <View style={s.grow}>
                    <Text numberOfLines={1} style={s.label}>
                      {row.title}
                    </Text>
                    <Text style={s.note}>
                      {row.agentDisplayName}
                      {row.sessionId === id ? ' · 当前' : ''}
                    </Text>
                  </View>
                </Tap>
                {!demo && (
                  <Tap
                    disabled={busy}
                    label={'删除' + row.title}
                    style={s.circle}
                    onPress={() => remove(row)}
                  >
                    <Trash2 color={c.muted} size={17} />
                  </Tap>
                )}
              </View>
            ))}
            {more && (
              <Tap
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    const rows = await client!.history(page);
                    setOlder([...older, ...rows]);
                    setMore(rows.length === 30);
                    setPage(page + 1);
                  })
                }
              >
                <Text style={s.link}>加载更多</Text>
              </Tap>
            )}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}
