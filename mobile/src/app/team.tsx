import { useEffect, useState, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { ArrowUp, ChevronLeft, Paperclip, Reply, X } from 'lucide-react-native';
import { getDocumentAsync } from 'expo-document-picker';
import { useStore } from '../store';
import { c, s, Tap } from '../components/ui';
import { fetch } from 'expo/fetch';
import { Answer } from '../components/Answer';
import { ShareFile } from '../components/Resource';
import { ChartCard, ProcessCard } from '../components/ActivityCard';
import { problem, stamp, type Chart, type TeamSession } from '../model';
import { matrix } from '../matrix';
import {
  validChart,
  chartType,
  directRoom,
  mediaUrl,
  members,
  mergeSync,
  progressType,
  textContent,
  type Rooms,
  type TeamEvent,
} from '../team';

function TeamChart({
  data,
  connection,
}: {
  data: TeamEvent['content'];
  connection: ReturnType<typeof matrix>;
}) {
  const url = mediaUrl(connection.origin, data.chartUrl);
  const [chart, setChart] = useState<Chart | undefined>(validChart(data.chart) ? data.chart : undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (chart || !url) return;
    const controller = new AbortController();
    fetch(url, { headers: connection.headers, credentials: 'omit', signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok || payload.id !== data.chartId || !validChart(payload)) throw Error();
        if (!controller.signal.aborted) setChart(payload);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [connection, chart, url, data.chartId]);
  return chart ? (
    <ChartCard chart={chart} />
  ) : (
    <Text style={s.note}>{failed || !url ? '无法加载图表' : '正在加载图表…'}</Text>
  );
}

// Matrix delivers the finished message. Animate only newly received replies in the visible room.
function TeamAnswer({ text, receivedAt }: { text: string; receivedAt?: number }) {
  const parts = useMemo(() => Array.from(text), [text]);
  const [count, setCount] = useState(() =>
    receivedAt && Date.now() - receivedAt < 1000 ? 4 : parts.length,
  );
  useEffect(() => {
    if (count >= parts.length) return;
    const timer = setTimeout(() => setCount((n) => n + Math.max(4, Math.ceil(parts.length / 45))), 24);
    return () => clearTimeout(timer);
  }, [parts, count]);
  return <Answer text={count >= parts.length ? text : parts.slice(0, count).join('')} />;
}
export default function Team() {
  const { demo, account, client } = useStore();
  const [session, setSession] = useState<TeamSession>();
  const [sync, setSync] = useState<Rooms>({ rooms: {}, direct: {} });
  const [peer, setPeer] = useState('');
  const [draft, setDraft] = useState('');
  const drafts = useRef(new Map<string, string>());
  const [reply, setReply] = useState<TeamEvent>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [revision, retry] = useState(0);
  const [foreground, setForeground] = useState(true);
  const [waiting, setWaiting] = useState<Record<string, string>>({});
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const follow = useRef(true);
  const connection = useMemo(
    () => (session && account ? matrix(session, account.origin) : undefined),
    [account, session],
  );
  const people = session ? members(session) : [];
  const roomId = session ? (peer ? directRoom(sync, session, peer) : session.roomId) : undefined;
  const room = roomId ? sync.rooms[roomId] : undefined;
  const label = (id: string) =>
    id === session?.userId ? '我' : (people.find((m) => m.id === id)?.label ?? id);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => setForeground(next === 'active'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (!client || demo || !account || !foreground) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function connect() {
      const config = await client!.team();
      if (signal.aborted) return;
      const service = matrix(config, account!.origin);
      setSession(config);
      let since = '';
      while (!signal.aborted) {
        const batch = await service.sync(since, signal);
        if (signal.aborted) return;
        if (!batch.next_batch) throw Error('团队同步未返回进度');
        const reset = !since;
        const receivedAt = reset ? undefined : Date.now();
        setSync((current) => mergeSync(reset ? { rooms: {}, direct: {} } : current, batch, receivedAt));
        if (reset && !batch.rooms?.join?.[config.roomId]) throw Error('尚未加入团队房间');
        since = batch.next_batch;
        setError('');
      }
    }
    void connect().catch((e) => {
      if (!signal.aborted) setError(problem(e));
    });
    return () => controller.abort();
  }, [client, demo, account, revision, foreground]);

  function switchRoom(id: string) {
    if (peer === id) return;
    follow.current = true;
    drafts.current.set(peer, draft);
    setPeer(id);
    setDraft(drafts.current.get(id) ?? '');
    setReply(undefined);
  }
  async function create() {
    if (!connection || !peer || sending) return;
    setSending(true);
    try {
      const id = await connection.create(peer, sync.direct);
      setWaiting((prev) => ({ ...prev, [peer]: id }));
    } catch (e) {
      Alert.alert('私聊创建失败', problem(e));
    } finally {
      setSending(false);
    }
  }
  async function send(file = false) {
    if (!roomId || !connection || !session || sending || (!file && !draft.trim())) return;
    setSending(true);
    try {
      let content;
      if (file) {
        const selection = await getDocumentAsync({ copyToCacheDirectory: true });
        if (selection.canceled) return;
        content = await connection.upload(selection.assets[0]);
      } else content = textContent(draft.trim(), session, !!peer, reply);
      await connection.send(roomId, content);
      follow.current = true;
      if (!file) {
        setDraft('');
        setReply(undefined);
      }
    } catch (e) {
      Alert.alert('发送失败', problem(e));
    } finally {
      setSending(false);
    }
  }
  const pending =
    waiting[peer] ||
    sync.direct[peer]?.find((id) => sync.rooms[id] && sync.rooms[id].members.length === 1);
  return (
    <SafeAreaView style={[s.grow, { backgroundColor: 'white' }]}>
      <KeyboardAvoidingView style={s.grow} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[s.row, { paddingHorizontal: 12 }]}>
          <Tap
            style={s.circle}
            label="返回"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/chats'))}
          >
            <ChevronLeft color={c.ink} size={26} />
          </Tap>
          <Text style={s.h2}>{peer ? label(peer) + ' · 私聊' : '团队聊天'}</Text>
        </View>
        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7, padding: 14 }}
          >
            {[{ id: '', label: '群聊' }, ...people].map((item) => (
              <Tap
                key={item.id}
                disabled={sending}
                style={{
                  paddingVertical: 9,
                  paddingHorizontal: 12,
                  backgroundColor: item.id === peer ? c.purple : c.base,
                  borderRadius: 18,
                }}
                onPress={() => switchRoom(item.id)}
              >
                <Text style={[s.note, { fontWeight: '600', color: item.id === peer ? 'white' : c.ink }]}>
                  {item.label}
                </Text>
              </Tap>
            ))}
          </ScrollView>
        </View>
        {demo && <Text style={[s.note, { padding: 20 }]}>请登录你的个人服务后使用团队聊天。</Text>}
        {!!error && (
          <Tap
            style={{ padding: 16 }}
            onPress={() => {
              setError('');
              retry(revision + 1);
            }}
          >
            <Text style={[s.note, { color: c.red }]}>{error} · 点此重新连接</Text>
          </Tap>
        )}
        <ScrollView
          key={peer}
          ref={list}
          style={{ backgroundColor: c.base }}
          contentContainerStyle={{ padding: 16, gap: 15 }}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={() => {
            follow.current = false;
          }}
          onScrollEndDrag={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            follow.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
          }}
          onContentSizeChange={() => {
            if (follow.current) list.current?.scrollToEnd({ animated: false });
          }}
        >
          {!demo && !error && (!session || !sync.rooms[session.roomId]) && (
            <ActivityIndicator color={c.purple} />
          )}
          {!!peer && !room && (
            <View style={[s.card, { padding: 20, gap: 16 }]}>
              <Text style={s.text}>
                {pending
                  ? '等待 ' + label(peer) + ' 加入…'
                  : '与 ' + label(peer) + ' 单独交流，消息只发到这个私聊房间。'}
              </Text>
              {!pending && (
                <Tap style={s.btn} disabled={sending || !!error} onPress={create}>
                  <Text style={[s.label, { color: 'white' }]}>发起私聊</Text>
                </Tap>
              )}
            </View>
          )}
          {room && !room.events.length && (
            <Text style={s.note}>{peer ? '发送第一条消息' : '在下方选择 @ 成员，或向团队提问。'}</Text>
          )}
          {room?.events.map((event) => {
            const mine = event.sender === session?.userId;
            const data = event.content;
            const file = connection ? mediaUrl(connection.origin, data.url) : undefined;
            const target = data['m.relates_to']?.['m.in_reply_to']?.event_id;
            const quoted = target ? room.events.find((e) => e.event_id === target) : undefined;
            const body = target ? data.body?.replace(/^(?:> .*\n)+\n/, '') : data.body;
            return (
              <View
                key={event.event_id}
                style={{
                  gap: 5,
                  alignSelf: mine ? 'flex-end' : 'stretch',
                  maxWidth: mine ? '90%' : '100%',
                }}
              >
                <View style={s.row}>
                  <Text style={[s.note, { color: mine ? c.muted : c.purple }]}>
                    {label(event.sender)} · {stamp(new Date(event.origin_server_ts).toISOString())}
                  </Text>
                  {event.type !== progressType && (
                    <Tap label="引用回复" onPress={() => setReply(event)} style={{ padding: 5 }}>
                      <Reply size={15} color={c.muted} />
                    </Tap>
                  )}
                </View>
                {event.type === progressType ? (
                  <ProcessCard data={data} live={data.status === 'RUNNING'} />
                ) : (
                  <View
                    style={{
                      padding: 13,
                      gap: 6,
                      borderRadius: 17,
                      backgroundColor: mine ? c.pale : 'white',
                    }}
                  >
                    {!!quoted && (
                      <Text style={s.note} numberOfLines={2}>
                        {label(quoted.sender)} · {quoted.content.body || quoted.content.title}
                      </Text>
                    )}
                    {event.type === chartType && connection ? (
                      <TeamChart data={data} connection={connection} />
                    ) : (
                      !file && (
                        <TeamAnswer
                          text={body || data.title || ''}
                          receivedAt={mine ? undefined : event.receivedAt}
                        />
                      )
                    )}
                    {!!file && connection && (
                      <ShareFile
                        key={file}
                        name={body || '附件'}
                        url={file}
                        previewUrl={file}
                        headers={connection.headers}
                        type={data.msgtype}
                        mime={data.info?.mimetype}
                        size={data.info?.size}
                        width={data.info?.w}
                        height={data.info?.h}
                      />
                    )}
                    {!!file && (
                      <Tap onPress={() => setDraft((prev) => prev + '\n' + data.url)}>
                        <Text style={s.link}>引用附件</Text>
                      </Tap>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
        {!!room && !error && (
          <View style={{ gap: 9, padding: 12 }}>
            {!peer && (
              <View style={[s.row, { justifyContent: 'space-evenly' }]}>
                {people.map((m) => (
                  <Tap
                    key={m.id}
                    disabled={sending}
                    onPress={() =>
                      setDraft((text) => text.replace(/@[a-z]*$/i, '') + '@' + m.label + ' ')
                    }
                  >
                    <Text style={s.link}>@{m.label}</Text>
                  </Tap>
                ))}
              </View>
            )}
            {reply && (
              <Tap style={s.row} onPress={() => setReply(undefined)}>
                <Text numberOfLines={1} style={[s.note, s.grow]}>
                  回复 {label(reply.sender)} · {reply.content.body || reply.content.title}
                </Text>
                <X size={16} color={c.muted} />
              </Tap>
            )}
            <View style={[s.row, { backgroundColor: c.base, borderRadius: 24, padding: 5, gap: 7 }]}>
              <Tap style={s.circle} disabled={sending} onPress={() => void send(true)} label="发送附件">
                <Paperclip color={c.muted} size={20} />
              </Tap>
              <TextInput
                style={[s.grow, s.text, { maxHeight: 115 }]}
                editable={!sending}
                placeholder={peer ? '发给 ' + label(peer) : '发给团队'}
                placeholderTextColor={c.muted}
                multiline
                value={draft}
                onChangeText={setDraft}
              />
              <Tap
                label="发送"
                disabled={sending || !draft.trim()}
                onPress={() => void send()}
                style={[s.circle, { backgroundColor: c.purple }]}
              >
                <ArrowUp color="white" size={21} />
              </Tap>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
