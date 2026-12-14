import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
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
  Plus,
  RefreshCw,
  Square,
  X,
} from 'lucide-react-native';
import * as Picker from 'expo-image-picker';
import { getDocumentAsync } from 'expo-document-picker';
import { useStore } from '../store';
import { useConversation } from '../useConversation';
import { problem, type Attachment, type Message } from '../model';
import { s, c, Tap, Logo } from '../components/ui';

function Bubble({ message }: { message: Message }) {
  const { account } = useStore();
  const mine = message.role === 'user';
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'stretch', gap: 8, maxWidth: mine ? '90%' : '100%' }}>
      {!mine && (
        <View style={[s.row, { gap: 7 }]}>
          <Logo size={23} />
          <Text style={s.link}>H Agent</Text>
        </View>
      )}
      {message.resources?.map((r, i) => {
        const safe = r.viewUrl?.startsWith('/api/chat/resources/') && !r.viewUrl.includes('..');
        return safe && r.mimeType?.startsWith('image/') && account?.token ? (
          <Image
            key={i}
            resizeMode="contain"
            style={{ width: 220, height: 180, borderRadius: 14 }}
            source={{
              uri: account.origin + r.viewUrl,
              headers: { Authorization: 'Bearer ' + account.token },
            }}
          />
        ) : (
          <Text key={i} style={s.note}>
            {r.fileName}
          </Text>
        );
      })}
      {!!message.content && (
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
    </View>
  );
}

export default function Chat() {
  const { id, title, mode } = useLocalSearchParams<{ id?: string; title?: string; mode?: string }>();
  const team = mode === 'team';
  const { demo } = useStore();
  const chat = useConversation(id, team);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<Attachment>();
  const [tools, setTools] = useState(false);
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const nearEnd = useRef(true);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const approval = chat.approval;
  async function choose(kind: string) {
    setTools(false);
    try {
      if (kind === 'file') {
        const result = await getDocumentAsync({ copyToCacheDirectory: true });
        if (!result.canceled) setFile(result.assets[0]);
      } else {
        if (kind === 'camera' && !(await Picker.requestCameraPermissionsAsync()).granted)
          throw Error('请在系统设置中允许访问相机');
        const result =
          kind === 'camera'
            ? await Picker.launchCameraAsync({ mediaTypes: ['images'] })
            : await Picker.launchImageLibraryAsync({ mediaTypes: ['images'] });
        if (!result.canceled) {
          const a = result.assets[0];
          setFile({ uri: a.uri, name: a.fileName || a.uri.split('/').pop() || 'photo.jpg' });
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
    const text = draft.trim() || (file ? '请帮我分析这个附件' : '');
    if (!text || chat.busy) return;
    nearEnd.current = true;
    setTools(false);
    setDraft('');
    setFile(undefined);
    void chat.execute({ text, file }).then((ok) => {
      if (!ok) {
        setDraft((current) => current || draft);
        setFile((current) => current ?? file);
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
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.grow}>
        <View
          style={[
            s.between,
            { paddingHorizontal: 12, paddingBottom: 7, borderBottomWidth: 1, borderBottomColor: c.line },
          ]}
        >
          <Tap
            label="返回"
            style={s.circle}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          >
            <ChevronLeft size={26} color={c.ink} />
          </Tap>
          <View style={[s.grow, { alignItems: 'center' }]}>
            <Text numberOfLines={1} style={s.label}>
              {title || (team ? '协作助手' : '通用助手')}
            </Text>
            {demo && <Text style={s.note}>本地体验</Text>}
          </View>
          <Tap
            label="同步会话"
            style={s.circle}
            disabled={!chat.id || chat.busy}
            onPress={() => void chat.execute()}
          >
            <RefreshCw color={c.muted} size={19} />
          </Tap>
        </View>
        <ScrollView
          ref={scroller}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ padding: 20, gap: 24, flexGrow: 1 }}
          onScroll={(e) => {
            const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
            nearEnd.current = contentSize.height - layoutMeasurement.height - contentOffset.y < 90;
          }}
          scrollEventThrottle={80}
          onContentSizeChange={() => {
            if (nearEnd.current) scroller.current?.scrollToEnd({ animated: false });
          }}
        >
          {!chat.id && !chat.busy && (
            <View style={{ gap: 16, paddingTop: 36 }}>
              <Logo size={52} />
              <Text style={s.title}>{team ? '一起完成一项任务' : '有什么可以帮你？'}</Text>
              <Text style={s.note}>
                {team
                  ? '描述目标和交付要求。需要批准的操作会在这里显示。'
                  : '发来一个问题、一张照片，或一份想读懂的文件。'}
              </Text>
              {(team
                ? ['调研并比较三个方案，最后给出建议', '把这个项目拆成一周的执行计划']
                : ['提取这份资料的重点和待办', '帮我规划一个轻松的周末']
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
          {chat.messages.map((m) => (
            <Bubble key={m.id} message={m} />
          ))}
          {chat.busy && (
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
          {file && (
            <View style={[s.between, { paddingLeft: 12 }]}>
              <Text style={[s.note, s.grow]} numberOfLines={1}>
                {file.name}
              </Text>
              <Tap label="移除附件" style={s.circle} onPress={() => setFile(undefined)}>
                <X color={c.muted} size={17} />
              </Tap>
            </View>
          )}
          {tools && (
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
            <Tap label="添加附件" style={s.circle} onPress={() => setTools(!tools)}>
              <Plus color={c.ink} size={22} />
            </Tap>
            <TextInput
              ref={input}
              value={draft}
              onChangeText={setDraft}
              style={[s.grow, { fontSize: 16, color: c.ink, maxHeight: 130, paddingVertical: 10 }]}
              editable={!approval}
              placeholder={approval ? '请先处理审批' : '发消息给 H Agent'}
              placeholderTextColor={c.muted}
              multiline
              maxLength={4000}
            />
            {chat.runId ? (
              <Tap
                label="停止执行"
                style={[s.circle, { backgroundColor: c.ink }]}
                onPress={() =>
                  Alert.alert('停止本次执行？', '其他设备上的本次执行也会停止。', [
                    { text: '返回', style: 'cancel' },
                    { text: '停止', style: 'destructive', onPress: chat.stop },
                  ])
                }
              >
                <Square size={15} color="white" fill="white" />
              </Tap>
            ) : (
              <Tap
                label="发送"
                disabled={chat.busy || !!approval || (!draft.trim() && !file)}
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
