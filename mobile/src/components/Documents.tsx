import { useState, useImperativeHandle, type Ref } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Text,
  TextInput,
  View,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FilePenLine, FileText, ScanText } from 'lucide-react-native';
import { documentMode, openDocument, recognitionPages, type EditorSelection, type DocumentQuote } from '../document';
import { useStore } from '../store';
import { s, c, Tap } from './ui';
import { Resource } from './Resource';
import { problem, status, type Canvas, type DocTask, type Decision } from '../model';

function LinkButton({
  label,
  disabled,
  press,
}: {
  label: string;
  disabled?: boolean;
  press: () => void;
}) {
  return (
    <Tap style={{ paddingVertical: 10, paddingHorizontal: 5 }} disabled={disabled} onPress={press}>
      <Text style={s.link}>{label}</Text>
    </Tap>
  );
}
export type DocumentActions = {
  sessionId: string;
  open: (result: EditorSelection) => void;
};

function confirmReplacement(draft: Canvas) {
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      '替换本对话的编辑稿？',
      '本对话已有' +
        (draft.title ? '《' + draft.title + '》' : '另一份编辑稿') +
        '。替换会丢失之前的修改，原始识别结果仍保留。建议先导出 Word。',
      [
        { text: '保留原稿', style: 'cancel', onPress: () => resolve(false) },
        { text: '替换', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function DocumentCard({
  task,
  actions,
  sync,
}: {
  task: DocTask;
  actions?: DocumentActions;
  sync: () => void;
}) {
  const { client } = useStore();
  const [busy, setBusy] = useState(false);
  const mode = documentMode(task);
  const failed = ['FAILED', 'BUDGET_EXHAUSTED'].includes(task.status);
  const running = ['PARSING', 'QUEUED', 'OCR_RUNNING', 'VERIFYING', 'GENERATING'].includes(
    task.status,
  );
  async function perform(action?: string) {
    if (!client || !actions || busy) return;
    setBusy(true);
    try {
      if (action) {
        await client.documentAction(actions.sessionId, task, action);
        sync();
      } else {
        const result = await openDocument(client, actions.sessionId, task, confirmReplacement);
        if (result) actions.open(result);
      }
    } catch (e) {
      Alert.alert('操作未完成', problem(e));
    } finally {
      setBusy(false);
    }
  }
  function action(label: string, name: string, confirmation?: string) {
    return (
      <LinkButton
        label={label}
        disabled={busy}
        press={() => {
          if (!confirmation) return void perform(name);
          Alert.alert(confirmation, task.fileName, [
            { text: '返回', style: 'cancel' },
            { text: '确认', onPress: () => void perform(name) },
          ]);
        }}
      />
    );
  }
  return (
    <View style={[s.card, { padding: 14, gap: 8 }]}>
      <View style={s.row}>
        <View style={[s.circle, { backgroundColor: c.pale, borderRadius: 14 }]}>
          {task.kind === 'GENERATE' ? (
            <FileText size={21} color={c.purple} />
          ) : (
            <ScanText size={21} color={c.purple} />
          )}
        </View>
        <View style={s.grow}>
          <Text style={s.label} numberOfLines={1}>
            {task.fileName || '文档'}
          </Text>
          <Text
            style={[
              s.note,
              { color: mode === 'edit' ? c.mint : mode === 'review' ? c.amber : c.muted },
            ]}
          >
            {status(task.status)}
          </Text>
        </View>
        {busy && <ActivityIndicator color={c.purple} />}
      </View>
      {!!task.detail && task.detail !== status(task.status) && (
        <Text style={s.note}>{task.detail}</Text>
      )}
      {!!task.downloadUrl && <Resource path={task.downloadUrl} name={task.fileName} />}
      {actions && mode && (
        <Tap
          disabled={busy}
          onPress={() => void perform()}
          style={[
            s.row,
            {
              minHeight: 44,
              justifyContent: 'center',
              backgroundColor: c.pale,
              borderRadius: 12,
              gap: 7,
            },
          ]}
        >
          <FilePenLine size={17} color={c.purple} />
          <Text style={s.link}>{mode === 'edit' ? '编辑识别结果' : '核对识别结果'}</Text>
        </Tap>
      )}
      {actions && (
        <View style={[s.row, { flexWrap: 'wrap' }]}>
          {failed && action('保留进度继续处理', 'CONTINUE')}
          {task.resumeStatus === 'NEEDS_RESUME' &&
            task.released &&
            !task.continuationCancelled &&
            action('继续原对话', 'RESUME')}
          {!task.continuationCancelled && running && action('取消任务', 'CANCEL', '取消此任务？')}
          {task.kind === 'PARSE' &&
            (mode === 'review' || failed) &&
            action('重新识别', 'REOCR', '按原设置重新识别？')}
        </View>
      )}
    </View>
  );
}

export function DocumentEditor({
  id,
  selection: initial,
  close,
  dismissRef,
}: {
  dismissRef: Ref<() => void>;
  id: string;
  selection: EditorSelection;
  close: (quote?: DocumentQuote) => void;
}) {
  const { client, account } = useStore();
  const source = initial.task;
  const draft = initial.mode === 'edit' ? initial.canvas : undefined;
  const [canvas, setCanvas] = useState(draft);
  const [review, setReview] = useState(initial.mode === 'review' ? source : undefined);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [pageIndex, setPageIndex] = useState(0);
  const [pages, setPages] = useState(() =>
    recognitionPages(draft?.content ?? '', source.startPage),
  );
  const page = pages[pageIndex];
  const text = pages.map((p) => p.marker + p.text).join('');
  const hasText = pages.some((p) => p.text.trim());
  function turnPage(index: number) {
    setPageIndex(index);
    select({ start: 0, end: 0 });
  }
  const [instruction, setInstruction] = useState('');
  const [selection, select] = useState({ start: 0, end: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = !!canvas && canvas.content !== text;
  function load(value: Canvas) {
    if (value.sourceTaskId !== source.taskId)
      throw Error('当前编辑稿已切换文件，请复制本地修改后返回对话。');
    setCanvas(value);
    setPages(recognitionPages(value.content, source.startPage));
    turnPage(0);
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(problem(e));
      Alert.alert('操作未完成', problem(e));
    } finally {
      setBusy(false);
    }
  }
  function confirm(title: string, fn: () => void) {
    Alert.alert(title, '此操作无法撤销。', [
      { text: '返回', style: 'cancel' },
      { text: '确认', onPress: fn },
    ]);
  }
  useImperativeHandle(dismissRef, () => dismiss);
  function dismiss() {
    if (busy) return;
    if (dirty || Object.keys(decisions).length) confirm('放弃未保存的修改？', () => close());
    else close();
  }
  function act(action: 'save' | 'title' | 'export' | 'continue' | 'quote') {
    if (!canvas || !client) return;
    const fragment = page.text.slice(selection.start, selection.end).trim();
    if (action === 'quote' && (!fragment || fragment.length > 1600))
      return Alert.alert('请在文稿中选中 1 至 1600 字');
    void run(async () => {
      let current = canvas;
      if (dirty) {
        current = await client.saveCanvas(id, current.revision, text);
        setCanvas(current);
      }
      if (action === 'save') return;
      if (action === 'quote') {
        close({fileName:source.fileName, page:page.number, revision:current.revision, fragment});
        return;
      }
      if (action === 'export') {
        await client.exportCanvas(id, current.revision);
        Alert.alert('已提交导出', '完成后文件将发送到对话。');
        return;
      }
      load(await client.changeCanvas(id, current.revision, action, '', instruction));
      if (action === 'continue') setInstruction('');
    });
  }
  const input = { ...s.text, backgroundColor: c.base, borderRadius: 12, padding: 14 };
  return (
    <SafeAreaView style={[s.grow, { paddingHorizontal: 16 }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.grow}>
        <View style={s.between}>
          <LinkButton label="关闭" disabled={busy} press={dismiss} />
          <Text style={[s.label, s.grow, { textAlign: 'center' }]} numberOfLines={1}>
            {review ? '核对识别结果' : '编辑识别结果'}
          </Text>
          {review ? (
            <View style={{ width: 44 }} />
          ) : (
            <LinkButton
              label={busy ? '处理中…' : '保存'}
              disabled={busy || !dirty}
              press={() => act('save')}
            />
          )}
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 12, paddingBottom: 48 }}
        >
          {(!canvas?.sourceResourceId || canvas.title) && (
            <Text style={s.label} numberOfLines={2}>
              {canvas?.title || source.fileName}
            </Text>
          )}
          {!!error && (
            <>
              <Text style={s.note}>{error}</Text>
              {canvas && (
                <LinkButton
                  label="重新载入服务端版本"
                  disabled={busy}
                  press={() =>
                    confirm('用服务端版本替换本地文稿？', () =>
                      run(async () => load(await client!.canvas(id))),
                    )
                  }
                />
              )}
            </>
          )}
          {canvas && (
            <>
              <Text style={s.note}>
                编辑稿 v{canvas.revision} · {dirty ? '未保存' : '已保存'}
              </Text>
              {!!canvas.sourceResourceId && (
                <>
                  <Resource
                    name={source.fileName || '原文'}
                    path={
                      '/api/chat/resources/' +
                      encodeURIComponent(canvas.sourceResourceId) +
                      '/content'
                    }
                  />
                </>
              )}
              {pages.length > 1 && (
                <View style={s.between}>
                  <LinkButton
                    label="上一页"
                    disabled={busy || pageIndex === 0}
                    press={() => turnPage(pageIndex - 1)}
                  />
                  <Text style={s.note}>
                    原文第 {page.number} 页 · 共 {pages.length} 页
                  </Text>
                  <LinkButton
                    label="下一页"
                    disabled={busy || pageIndex === pages.length - 1}
                    press={() => turnPage(pageIndex + 1)}
                  />
                </View>
              )}
              <TextInput
                key={pageIndex}
                multiline
                textAlignVertical="top"
                editable={!busy}
                value={page.text}
                onChangeText={(value) =>
                  setPages((current) =>
                    current.map((part, i) => (i === pageIndex ? { ...part, text: value } : part)),
                  )
                }
                onSelectionChange={(e) => select(e.nativeEvent.selection)}
                placeholder="编辑识别出的文字"
                style={[input, { height: 260 }]}
              />
              <View style={s.between}>
                {(
                  [
                    ['quote', '引用选区'],
                    ['title', 'AI 起名'],
                    ['export', '导出 Word'],
                  ] as const
                ).map(([a, label]) => (
                  <LinkButton
                    key={a}
                    label={label}
                    disabled={
                      busy || !hasText || (a === 'quote' && selection.start === selection.end)
                    }
                    press={() => act(a)}
                  />
                ))}
              </View>
              <View style={[s.row, { gap: 10 }]}>
                <TextInput
                  style={[input, s.grow]}
                  placeholder="输入续写要求"
                  value={instruction}
                  editable={!busy}
                  onChangeText={setInstruction}
                />
                <LinkButton
                  label="续写"
                  disabled={busy || !instruction.trim()}
                  press={() => act('continue')}
                />
              </View>
            </>
          )}
          {review && (
            <>
              {!review.pages?.some((page) => page.blocks.length) && (
                <Text style={s.note}>暂无待核对区域，请返回对话刷新识别状态。</Text>
              )}
              {review.pages?.map((page) => (
                <View key={page.number}>
                  <Text style={s.note}>第 {page.number} 页</Text>
                  {page.blocks.map((b) => (
                    <View key={b.id}>
                      {account?.token && (
                        <Image
                          resizeMode="contain"
                          style={{ height: 180, width: '100%' }}
                          source={{
                            uri:
                              account.origin +
                              '/api/chat/documents/sessions/' +
                              encodeURIComponent(id) +
                              '/tasks/' +
                              encodeURIComponent(review.taskId) +
                              '/blocks/' +
                              encodeURIComponent(b.id) +
                              '/image',
                            headers: { Authorization: 'Bearer ' + account.token },
                          }}
                        />
                      )}
                      <LinkButton
                        label="重新识别此区域"
                        disabled={busy}
                        press={() =>
                          run(async () => {
                            const suggestion = await client!.reocr(id, review, b.id);
                            Alert.alert('识别建议', suggestion, [
                              { text: '保留原文' },
                              {
                                text: '采用建议',
                                onPress: () =>
                                  setDecisions((prev) => ({
                                    ...prev,
                                    [b.id]: { blockId: b.id, action: 'CORRECT', text: suggestion },
                                  })),
                              },
                            ]);
                          })
                        }
                      />
                      <TextInput
                        multiline
                        editable={!busy}
                        style={input}
                        value={decisions[b.id]?.text ?? b.text}
                        onChangeText={(value) =>
                          setDecisions({
                            ...decisions,
                            [b.id]: { blockId: b.id, action: 'CORRECT', text: value },
                          })
                        }
                      />
                      {b.canAccept && (
                        <LinkButton
                          label={decisions[b.id]?.action === 'ACCEPT' ? '已接受原文' : '接受原文'}
                          disabled={busy}
                          press={() =>
                            setDecisions({
                              ...decisions,
                              [b.id]: { blockId: b.id, action: 'ACCEPT' },
                            })
                          }
                        />
                      )}
                    </View>
                  ))}
                </View>
              ))}
              <LinkButton
                label="提交核对"
                disabled={busy || !Object.keys(decisions).length}
                press={() =>
                  run(async () => {
                    const result = await client!.decideBlocks(id, review, Object.values(decisions));
                    setDecisions({});
                    if (documentMode(result) === 'review') setReview(result);
                    else close();
                  })
                }
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
