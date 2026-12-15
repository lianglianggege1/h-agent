import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Modal,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import {
  ArrowUp,
  Camera,
  ChevronLeft,
  Image as Picture,
  Paperclip,
  Pause,
  Plus,
  RefreshCw,
  Ellipsis,
  FilePenLine,
  Square,
  X,
} from 'lucide-react-native';
import * as Picker from 'expo-image-picker';
import { getDocumentAsync } from 'expo-document-picker';
import { ChatMenu } from '../components/ChatMenu';
import { Documents } from '../components/Documents';
import { Answer } from '../components/Answer';
import { Resource } from '../components/Resource';
import { MediaPreview } from '../components/MediaPreview';
import { kindOf, resourcePath } from '../media';
import { OrderCard } from '../components/OrderCard';
import { ActivityCard, ChildLink } from '../components/ActivityCard';
import { timeline } from '../stream';
import { useStore } from '../store';
import { useConversation } from '../useConversation';
import { problem, status, type Attachment, type Order, type Session, type Message } from '../model';
import { s, c, Tap, Logo } from '../components/ui';

function Bubble({
  message,
  name,
  edit,
  reuse,
}: {
  reuse?: (file: Attachment) => void;
  message: Message;
  name: string;
  edit?: () => void;
}) {
  const mine = message.role === 'user';
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'stretch', gap: 8, maxWidth: mine ? '90%' : '100%' }}>
      {!mine && (
        <View style={[s.row, { gap: 7 }]}>
          <Logo size={23} />
          <Text style={s.link}>{name}</Text>
        </View>
      )}
      {!!message.payload?.status &&
        !(
          message.resources?.length &&
          ['READY', 'COMPLETED', 'SUCCEEDED'].includes(message.payload.status)
        ) && <Text style={s.note}>{status(message.payload.status)}</Text>}
      {message.resources?.map((r, i) => {
        return (
          <View key={r.id || r.viewUrl || i} style={{ gap: 5 }}>
            <Resource
              preview
              id={r.id}
              path={r.viewUrl || r.downloadUrl}
              name={r.fileName || '附件'}
              mime={r.mimeType}
              type={r.type || message.messageType}
              size={r.fileSize}
              width={r.width}
              height={r.height}
            />
            {reuse && r.id && (
              <Tap onPress={() => reuse({ resourceId: r.id!, name: r.fileName, mimeType: r.mimeType })}>
                <Text style={s.link}>引用到输入框</Text>
              </Tap>
            )}
          </View>
        );
      })}
      {!!message.content && !mine && <Answer text={message.content} />}
      {!!message.content && mine && (
        <Text
          selectable
          style={[
            s.text,
            mine && {
              backgroundColor: c.pale,
              paddingHorizontal: 16,
              paddingVertical: 11,
              borderRadius: 18,
              borderBottomRightRadius: 5,
            },
          ]}
        >
          {message.content}
        </Text>
      )}
      {edit && (
        <Tap onPress={edit} style={{ alignSelf: 'flex-end' }}>
          <Text style={s.note}>编辑并重新生成</Text>
        </Tap>
      )}
    </View>
  );
}

const modes = [
  ['DEFAULT', '标准审批'],
  ['EXPLORE', '只读探索'],
  ['ACCEPT_EDITS', '自动接受编辑'],
  ['DONT_ASK', '自动拒绝需审批操作'],
  ['BYPASS', '完全放行'],
];
export default function Chat() {
  const params = useLocalSearchParams<{
    id?: string;
    title?: string;
    mode?: string;
    agentId?: string;
    runtime?: string;
    promptId?: string;
    name?: string;
    summary?: string;
    root?: string;
    retry?: string;
    canvas?: string;
  }>();
  const { id, title, mode } = params;
  const { demo, client, sessions, account } = useStore();
  const [metadata, setMetadata] = useState<Session>();
  const history = sessions.find((row) => row.sessionId === id) ?? metadata;
  useEffect(() => {
    if (!id || demo || mode === 'child' || !client || history) return;
    let active = true;
    void client
      .session(id)
      .then((row) => {
        if (active) setMetadata(row);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [client, id, demo, mode, history]);
  const agentId =
    params.agentId || history?.agentId || (mode === 'team' ? 'harness-agent' : 'standard-chat');
  const harness =
    (params.runtime || history?.runtimeType) === 'HARNESS_STREAMING' ||
    ['harness-agent', 'order-processing-assistant'].includes(agentId);
  const name = params.name || history?.agentDisplayName || (harness ? '协作助手' : '通用助手');
  const [permission, setPermission] = useState('DEFAULT');
  const chat = useConversation(
    id,
    agentId,
    harness,
    params.promptId ? Number(params.promptId) : undefined,
    harness ? permission : undefined,
    params.root,
  );
  const current = sessions.find((row) => row.sessionId === chat.id) ?? history;
  const dismissDocs = useRef<(() => void) | null>(null);
  const [menu, setMenu] = useState(false);
  const [docs, setDocs] = useState<'directory' | 'chat' | null>(
    params.canvas === 'open' && id && chat.documentTools ? 'directory' : null,
  );
  const [quote, setQuote] = useState('');
  const [draft, setDraft] = useState('');
  const [localPreview, setLocalPreview] = useState<{ uri: string; name: string; mimeType?: string }>();
  const [files, setFiles] = useState<Attachment[]>([]);
  const [editing, setEditing] = useState('');
  const showCanvas = mode !== 'child' && chat.documentTools && !editing;
  const [orderRefs, setOrderRefs] = useState<string[]>([]);
  const [searchOrder, setSearchOrder] = useState('');
  const [orders, setOrders] = useState<{ orders: Order[]; generation: string }>();
  const { messages, cards } = chat.conversation;
  const lastMessage = messages.at(-1);
  const writing =
    !!chat.runId &&
    lastMessage?.role === 'assistant' &&
    !!lastMessage.content &&
    Object.values(cards).some((card) => card.content.runId === chat.runId && card.content.answerStarted);
  const lastUser = messages.filter((m) => m.role === 'user').at(-1)?.id;
  const children = new Map(chat.children.map((child) => [child.sessionId, child]));
  let latest = 0;
  for (const { content } of Object.values(cards)) {
    if (content.subagent && (chat.busy || !children.has(content.subagent.sessionId)))
      children.set(content.subagent.sessionId, content.subagent);
    if (content.plan) latest = Math.max(latest, content.plan.version);
  }
  function reference(text: string) {
    setOrders(undefined);
    if (editing) return;
    if (orderRefs.length >= 20) return Alert.alert('最多引用 20 个订单或工单');
    setOrderRefs((prev) => (prev.includes(text) ? prev : [...prev, text]));
    input.current?.focus();
  }
  async function pickOrder() {
    if (!client || chat.busy) return;
    if (orders) {
      setOrders(undefined);
      return;
    }
    try {
      const threadId = chat.id || (await chat.prepare());
      if (threadId) {
        setSearchOrder('');
        setOrders(await client.orders(threadId));
      }
    } catch (e) {
      Alert.alert('加载订单失败', problem(e));
    }
  }
  const [tools, setTools] = useState(false);
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const nearEnd = useRef(true);
  const opened = useRef(false);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const approval = chat.approval;
  async function choose(kind: string) {
    setTools(false);
    try {
      if (kind === 'file') {
        const result = await getDocumentAsync({ copyToCacheDirectory: true });
        if (!result.canceled) setFiles((prev) => [...prev, result.assets[0]]);
      } else {
        if (kind === 'camera' && !(await Picker.requestCameraPermissionsAsync()).granted)
          throw Error('请在系统设置中允许访问相机');
        const result =
          kind === 'camera'
            ? await Picker.launchCameraAsync({ mediaTypes: ['images'] })
            : await Picker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'] });
        if (!result.canceled) {
          const a = result.assets[0];
          setFiles((prev) => [
            ...prev,
            {
              uri: a.uri,
              name:
                a.fileName || a.uri.split('/').pop() || (a.type === 'video' ? 'video.mp4' : 'photo.jpg'),
              mimeType: a.mimeType,
            },
          ]);
        }
      }
    } catch (e) {
      Alert.alert('选择附件失败', problem(e));
    }
  }
  useEffect(() => {
    if (mode === 'photo' || mode === 'file') {
      const timer = setTimeout(() => void choose(mode), 350);
      return () => clearTimeout(timer);
    }
  }, [mode]);
  function send() {
    const text =
      (draft.trim() || (files.length ? '请帮我分析附件' : '')) +
      (quote ? '\n\n画布选区：\n' + quote : '') +
      orderRefs.map((v) => '\n\n' + v).join('');
    if (!text || chat.busy) return;
    if (text.length > 4000) {
      Alert.alert('消息和引用合计不能超过 4000 字');
      return;
    }
    nearEnd.current = true;
    setTools(false);
    setDraft('');
    setFiles([]);
    setQuote('');
    setOrderRefs([]);
    setOrders(undefined);
    setEditing('');
    void chat
      .execute(editing ? { operation: 'edit', messageId: editing, text } : { text, files })
      .then((ok) => {
        if (!ok) {
          setDraft((current) => current || draft);
          setFiles((current) => (current.length ? current : files));
          setEditing(editing);
          setQuote((current) => current || quote);
          setOrderRefs((current) => Array.from(new Set([...orderRefs, ...current])));
        }
      });
  }
  function decide(decision: 'APPROVE' | 'DENY') {
    if (!approval) return;
    const verb = decision === 'APPROVE' ? '批准' : '拒绝';
    Alert.alert('确认' + verb + '本次操作？', approval.actions.map((a) => a.summary).join('\n'), [
      { text: '返回', style: 'cancel' },
      { text: verb, onPress: () => void chat.execute({ approvalId: approval.approvalId, decision }) },
    ]);
  }
  return (
    <SafeAreaView style={[s.grow, { backgroundColor: 'white' }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.grow}>
        <View
          style={[
            s.between,
            { paddingHorizontal: 12, paddingBottom: 7, borderBottomWidth: 1, borderBottomColor: c.line },
          ]}
        >
          <Tap
            label="返回"
            style={[s.circle, showCanvas && { marginRight: 44 }]}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          >
            <ChevronLeft size={26} color={c.ink} />
          </Tap>
          <View style={[s.grow, { alignItems: 'center' }]}>
            <Text numberOfLines={1} style={s.label}>
              {current?.title || title || name}
            </Text>
            {(title || current?.title) && (
              <Text numberOfLines={1} style={s.note}>
                {name}
                {current?.approvalMode
                  ? ' · ' +
                    (modes.find(([key]) => key === current.approvalMode)?.[1] ?? current.approvalMode)
                  : ''}
              </Text>
            )}
            {demo && <Text style={s.note}>本地体验</Text>}
          </View>
          {mode !== 'child' ? (
            <View style={[s.row, { gap: 0 }]}>
              {showCanvas && (
                <Tap
                  label="文档画布"
                  style={s.circle}
                  disabled={!chat.id && chat.busy}
                  onPress={async () => {
                    if (chat.id || (await chat.prepare())) setDocs('chat');
                  }}
                >
                  <FilePenLine size={20} color={c.purple} />
                </Tap>
              )}
              <Tap label="会话菜单" style={s.circle} onPress={() => setMenu(true)}>
                <Ellipsis size={24} color={c.ink} />
              </Tap>
            </View>
          ) : (
            <Tap
              label="同步会话"
              style={s.circle}
              disabled={!chat.id || chat.busy}
              onPress={() => void chat.execute()}
            >
              <RefreshCw color={c.muted} size={19} />
            </Tap>
          )}
        </View>
        {menu && (
          <ChatMenu
            close={() => setMenu(false)}
            current={{
              title: current?.title || title || '',
              name,
              agentId,
              runtime: params.runtime || current?.runtimeType,
              promptId: current?.promptId ?? (params.promptId ? Number(params.promptId) : undefined),
              dirty: !!(draft || editing || quote || orderRefs.length || files.length),
              sync: chat.id && !chat.busy ? chat.syncIfIdle : undefined,
            }}
          />
        )}
        {docs && chat.id && (
          <Modal animationType="slide" onRequestClose={() => dismissDocs.current?.()}>
            <Documents
              dismissRef={dismissDocs}
              id={chat.id}
              close={(value) => {
                setDocs(null);
                if (docs === 'directory' && !value) {
                  if (router.canGoBack()) router.back();
                  else router.replace('/canvases');
                  return;
                }
                if (value) setQuote(value);
                chat.syncIfIdle();
              }}
            />
          </Modal>
        )}
        {Array.from(children.values()).some(
          (item) => !item.parentSessionId || item.parentSessionId === chat.id,
        ) && (
          <View>
            <ScrollView horizontal contentContainerStyle={{ gap: 8, padding: 8 }}>
              {Array.from(children.values())
                .filter((item) => !item.parentSessionId || item.parentSessionId === chat.id)
                .map((item) => (
                  <ChildLink key={item.sessionId} compact root={params.root || chat.id} item={item} />
                ))}
            </ScrollView>
          </View>
        )}
        <ScrollView
          ref={scroller}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ padding: 20, gap: 24, flexGrow: 1 }}
          onScrollBeginDrag={() => {
            nearEnd.current = false;
          }}
          onScroll={(e) => {
            const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
            nearEnd.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 90;
          }}
          scrollEventThrottle={80}
          onContentSizeChange={() => {
            if (nearEnd.current && (!opened.current || chat.busy || !!orders))
              scroller.current?.scrollToEnd({ animated: false });
            if (messages.length) opened.current = true;
          }}
        >
          {!chat.id && !chat.busy && (
            <View style={{ gap: 16, paddingTop: 36 }}>
              <Logo size={52} />
              <Text style={s.title}>{name}</Text>
              <Text style={s.note}>
                {params.summary ||
                  (harness
                    ? '描述目标和交付要求。需要批准的操作会在这里显示。'
                    : '发来一个问题、一张照片，或一份想读懂的文件。')}
              </Text>
              {harness && (
                <View style={{ gap: 8 }}>
                  <Text style={s.label}>批准模式</Text>
                  <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
                    {modes.map(([key, label]) => (
                      <Tap
                        key={key}
                        style={{
                          backgroundColor: permission === key ? c.pale : c.base,
                          padding: 10,
                          borderRadius: 12,
                        }}
                        onPress={() => {
                          if (key === 'BYPASS')
                            Alert.alert('完全放行？', '本次会话将跳过权限确认，仅用于可信环境。', [
                              { text: '取消', style: 'cancel' },
                              { text: '确认', onPress: () => setPermission(key) },
                            ]);
                          else setPermission(key);
                        }}
                      >
                        <Text style={permission === key ? s.link : s.note}>{label}</Text>
                      </Tap>
                    ))}
                  </View>
                </View>
              )}
              {(agentId === 'harness-agent'
                ? ['调研并比较三个方案，最后给出建议', '把这个项目拆成一周的执行计划']
                : agentId === 'standard-chat' && !params.promptId
                  ? ['提取这份资料的重点和待办', '帮我规划一个轻松的周末']
                  : ['你能帮我完成哪些任务？']
              ).map((text) => (
                <Tap
                  key={text}
                  onPress={() => {
                    setDraft(text);
                    input.current?.focus();
                  }}
                  style={[s.card, { padding: 15, backgroundColor: c.base }]}
                >
                  <Text style={s.text}>{text}</Text>
                </Tap>
              ))}
            </View>
          )}
          {!!chat.before && (
            <Tap
              disabled={chat.loadingOlder || chat.busy}
              onPress={() => {
                nearEnd.current = false;
                void chat.more();
              }}
            >
              <Text style={[s.link, { textAlign: 'center' }]}>
                {chat.loadingOlder ? '正在加载…' : '加载更早的消息'}
              </Text>
            </Tap>
          )}
          {timeline(chat.conversation).map((item) =>
            'activityType' in item ? (
              <ActivityCard
                key={'card-' + item.id}
                card={item}
                root={params.root || chat.id}
                sync={chat.syncIfIdle}
                documents={chat.documentTools && !editing && chat.id ? () => setDocs('chat') : undefined}
                live={chat.busy}
                latest={latest === item.content.plan?.version}
                reference={reference}
                submit={chat.busy || approval ? undefined : (text) => void chat.execute({ text })}
              />
            ) : (
              <Bubble
                key={item.id}
                message={item}
                name={name}
                reuse={
                  !demo && !editing && files.length < 20
                    ? (file) => {
                        setFiles((prev) =>
                          'resourceId' in file &&
                          prev.some((f) => 'resourceId' in f && f.resourceId === file.resourceId)
                            ? prev
                            : [...prev, file],
                        );
                        input.current?.focus();
                      }
                    : undefined
                }
                edit={
                  !demo &&
                  !chat.busy &&
                  !approval &&
                  item.id === lastUser &&
                  /^\d+$/.test(item.id) &&
                  !orderRefs.length &&
                  !quote &&
                  !draft &&
                  !files.length
                    ? () => {
                        setEditing(item.id);
                        setDraft(item.content);
                        input.current?.focus();
                      }
                    : undefined
                }
              />
            ),
          )}
          {writing && (
            <View
              style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.purple, marginTop: -16 }}
            />
          )}
          {orders && (
            <View style={s.block}>
              <Text style={s.h2}>{orders.orders.length ? '选择订单或工单' : '没有可选的订单'}</Text>
              <TextInput
                value={searchOrder}
                onChangeText={setSearchOrder}
                placeholder="搜索订单、工单编号或名称"
                style={s.field}
              />
              {orders.orders
                .filter((order) =>
                  [order.title, order.id, ...(order.tickets ?? []).flatMap((t) => [t.id, t.title])]
                    .join(' ')
                    .toLowerCase()
                    .includes(searchOrder.trim().toLowerCase()),
                )
                .map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    generation={orders.generation}
                    thread={chat.id}
                    sync={() => {
                      setOrders(undefined);
                      chat.syncIfIdle();
                    }}
                    sendCard
                    disabled={chat.busy}
                    reference={reference}
                  />
                ))}
            </View>
          )}
          {chat.busy && !writing && (
            <View style={s.row}>
              <ActivityIndicator color={c.purple} />
              <Text style={s.note}>{chat.runId ? '助手正在处理…' : '正在同步…'}</Text>
            </View>
          )}
          {approval && !chat.busy && (
            <View style={[s.card, { padding: 18, gap: 14, backgroundColor: '#FFF8EB' }]}>
              <Text style={[s.h2, { color: c.amber }]}>等待你批准</Text>
              {approval.actions.map((a, i) => (
                <View key={i}>
                  <Text style={s.note}>{a.toolName}</Text>
                  <Text style={s.text}>{a.summary}</Text>
                </View>
              ))}
              <View style={s.row}>
                <Tap
                  style={[s.btn, s.grow, { backgroundColor: 'white' }]}
                  onPress={() => decide('DENY')}
                >
                  <Text style={s.label}>拒绝</Text>
                </Tap>
                <Tap
                  style={[s.btn, s.grow]}
                  disabled={!approval.actions.length}
                  onPress={() => decide('APPROVE')}
                >
                  <Text style={[s.label, { color: 'white' }]}>本次批准</Text>
                </Tap>
              </View>
            </View>
          )}
        </ScrollView>
        <View style={{ paddingHorizontal: 15, paddingBottom: 9, gap: 7 }}>
          {!!chat.error && (
            <Tap onPress={() => void chat.execute()} disabled={!chat.id}>
              <Text style={[s.note, { color: c.red }]}>
                {chat.error}
                {chat.id ? ' · 点此同步，不会重发' : ''}
              </Text>
            </Tap>
          )}
          {editing && (
            <Tap
              onPress={() => {
                setEditing('');
                setDraft('');
              }}
            >
              <Text style={s.link}>正在编辑上条消息 · 取消</Text>
            </Tap>
          )}
          {!!orderRefs.length && (
            <ScrollView
              horizontal
              style={{ maxHeight: 44 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 8 }}
            >
              {orderRefs.map((text) => (
                <Tap
                  key={text}
                  label={'移除' + text}
                  onPress={() => setOrderRefs(orderRefs.filter((v) => v !== text))}
                  style={[s.row, { gap: 8, backgroundColor: c.pale, borderRadius: 12, padding: 10 }]}
                >
                  <Text style={s.note}>{text}</Text>
                  <X size={14} color={c.muted} />
                </Tap>
              ))}
            </ScrollView>
          )}
          {!!quote && (
            <View style={s.between}>
              <Text numberOfLines={1} style={[s.note, s.grow]}>
                画布引用 · {quote}
              </Text>
              <Tap onPress={() => setQuote('')}>
                <Text style={s.link}>移除</Text>
              </Tap>
            </View>
          )}
          {!!params.retry && !chat.busy && !approval && !editing && (
            <Tap
              onPress={() => {
                setDraft('请重试此分支原委托：\n' + params.retry);
                input.current?.focus();
              }}
              disabled={!!draft}
            >
              <Text style={s.link}>重试分支</Text>
            </Tap>
          )}
          {chat.paused && !chat.busy && !approval && !editing && (
            <Tap onPress={() => void chat.execute({ operation: 'continue', sourceRunId: chat.paused! })}>
              <Text style={s.link}>已暂停 · 继续回答</Text>
            </Tap>
          )}
          {agentId === 'order-processing-assistant' && !chat.busy && !editing && (
            <Tap onPress={pickOrder}>
              <Text style={s.link}>{orders ? '收起订单' : '选择订单或工单'}</Text>
            </Tap>
          )}
          {!!files.length && (
            <ScrollView style={{ maxHeight: 112 }}>
              {files.map((file, index) => {
                const media = kindOf({ name: file.name, mime: file.mimeType });
                const path =
                  'resourceId' in file ? resourcePath(undefined, file.resourceId)?.preview : undefined;
                const uri =
                  'uri' in file ? file.uri : path && account ? account.origin + path : undefined;
                return (
                  <View key={index} style={[s.between, { paddingLeft: 12 }]}>
                    {!!uri && media !== 'file' && (
                      <Tap
                        label={'预览' + file.name}
                        onPress={() =>
                          setLocalPreview({ uri, name: file.name, mimeType: file.mimeType })
                        }
                      >
                        {media === 'image' ? (
                          <Image
                            source={{
                              uri,
                              headers: path ? { Authorization: 'Bearer ' + account?.token } : undefined,
                            }}
                            style={{ width: 42, height: 42, borderRadius: 8 }}
                          />
                        ) : (
                          <Text style={s.link}>播放</Text>
                        )}
                      </Tap>
                    )}
                    <Text style={[s.note, s.grow]} numberOfLines={1}>
                      {file.name}
                    </Text>
                    <Tap
                      label="移除附件"
                      style={s.circle}
                      onPress={() => setFiles(files.filter((_, i) => i !== index))}
                    >
                      <X color={c.muted} size={17} />
                    </Tap>
                  </View>
                );
              })}
            </ScrollView>
          )}
          {localPreview && (
            <Modal animationType="fade" onRequestClose={() => setLocalPreview(undefined)}>
              <SafeAreaView
                style={[
                  s.grow,
                  { backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center', gap: 22 },
                ]}
              >
                <MediaPreview
                  name={localPreview.name}
                  uri={localPreview.uri}
                  mime={localPreview.mimeType}
                  headers={
                    account?.token &&
                    localPreview.uri.startsWith(account.origin + '/api/chat/resources/')
                      ? { Authorization: 'Bearer ' + account.token }
                      : {}
                  }
                />
                <Tap style={s.circle} label="关闭预览" onPress={() => setLocalPreview(undefined)}>
                  <X size={22} color={c.ink} />
                </Tap>
              </SafeAreaView>
            </Modal>
          )}
          {tools && !editing && files.length < 20 && (
            <View style={[s.row, { justifyContent: 'space-around' }]}>
              {(
                [
                  ['camera', '拍照', Camera],
                  ['photo', '相册', Picture],
                  ['file', '文件', Paperclip],
                ] as const
              ).map(([kind, label, Icon]) => (
                <Tap key={kind} onPress={() => choose(kind)} style={[s.row, { padding: 10, gap: 6 }]}>
                  <Icon size={20} color={c.purple} />
                  <Text style={s.note}>{label}</Text>
                </Tap>
              ))}
            </View>
          )}
          <View style={[s.row, { backgroundColor: c.base, borderRadius: 25, padding: 6, gap: 6 }]}>
            <Tap
              disabled={!!editing || files.length >= 20}
              label="添加附件"
              style={s.circle}
              onPress={() => setTools(!tools)}
            >
              <Plus color={c.ink} size={22} />
            </Tap>
            <TextInput
              ref={input}
              value={draft}
              onChangeText={setDraft}
              style={[s.grow, { fontSize: 16, color: c.ink, maxHeight: 130, paddingVertical: 10 }]}
              editable={!approval}
              placeholder={approval ? '请先处理审批' : '发消息给 ' + name}
              placeholderTextColor={c.muted}
              multiline
              maxLength={4000}
            />
            {chat.runId && !demo && (
              <Tap label="暂停" style={s.circle} onPress={() => void chat.stop(true)}>
                <Pause size={18} color={c.purple} />
              </Tap>
            )}
            {chat.runId ? (
              <Tap
                label="停止执行"
                style={[s.circle, { backgroundColor: c.ink }]}
                onPress={() =>
                  Alert.alert('停止本次执行？', '其他设备上的本次执行也会停止。', [
                    { text: '返回', style: 'cancel' },
                    { text: '停止', style: 'destructive', onPress: () => void chat.stop() },
                  ])
                }
              >
                <Square size={15} color="white" fill="white" />
              </Tap>
            ) : (
              <Tap
                label="发送"
                disabled={
                  chat.busy ||
                  !!approval ||
                  (!draft.trim() && !files.length && !quote && !orderRefs.length)
                }
                onPress={send}
                style={[s.circle, { backgroundColor: c.purple }]}
              >
                <ArrowUp color="white" size={22} />
              </Tap>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
