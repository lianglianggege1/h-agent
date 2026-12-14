import { useState, useEffect, useImperativeHandle, type Ref } from 'react';
import {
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
export function Documents({
  id,
  close,
  dismissRef,
}: {
  dismissRef: Ref<() => void>;
  id: string;
  close: (quote?: string) => void;
}) {
  const { client, account } = useStore();
  const [canvas, setCanvas] = useState<Canvas>();
  const [tasks, setTasks] = useState<DocTask[]>([]);
  const [review, setReview] = useState<DocTask>();
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [pageNumber, setPageNumber] = useState('1');
  const [text, setText] = useState('');
  const [instruction, setInstruction] = useState('');
  const [selection, select] = useState({ start: 0, end: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = !!canvas && canvas.content !== text;
  function load(value: Canvas) {
    setCanvas(value);

    setText(value.content);
    select({ start: 0, end: 0 });
  }
  useEffect(() => {
    if (!client) return;
    let active = true;
    void client
      .canvas(id)
      .then((value) => {
        if (active) load(value);
      })
      .catch((e) => {
        if (active) setError(problem(e));
      });
    const refresh = () =>
      client
        .documents(id)
        .then((rows) => {
          if (active) setTasks(rows);
        })
        .catch((e) => {
          if (active) setError(problem(e));
        });
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, id]);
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
  function act(action: 'save' | 'title' | 'export' | 'continue' | 'import' | 'quote', taskId = '') {
    if (!canvas || !client) return;
    const fragment = text.slice(selection.start, selection.end).trim();
    if (action === 'quote' && (!fragment || fragment.length > 1600))
      return Alert.alert('请在文稿中选中 1 至 1600 字');
    void run(async () => {
      let current = canvas;
      if (dirty && action !== 'import') {
        current = await client.saveCanvas(id, current.revision, text);
        setCanvas(current);
      }
      if (action === 'save') return;
      if (action === 'quote') {
        const location = current.sourceTaskId
          ? '原文任务 ' + current.sourceTaskId + '，第 ' + (Number(pageNumber) || 1) + ' 页\n'
          : '';
        close(location + '画布 v' + current.revision + '\n' + fragment);
        return;
      }
      if (action === 'export') {
        await client.exportCanvas(id, current.revision);
        Alert.alert('已提交导出', '完成后文件将发送到对话。');
        return;
      }
      load(await client.changeCanvas(id, current.revision, action, taskId, instruction));
      if (action === 'continue') setInstruction('');
    });
  }
  function taskAction(task: DocTask, action: string) {
    void run(async () => {
      const updated = await client!.documentAction(id, task, action);
      setTasks((rows) => rows.map((t) => (t.taskId === updated.taskId ? updated : t)));
    });
  }
  const source = tasks.find((t) => t.taskId === canvas?.sourceTaskId);
  const input = { ...s.text, backgroundColor: c.base, borderRadius: 12, padding: 14 };
  return (
    <SafeAreaView style={[s.grow, { paddingHorizontal: 16 }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.grow}>
        <View style={s.between}>
          <LinkButton label="关闭" disabled={busy} press={dismiss} />
          <Text style={[s.label, s.grow, { textAlign: 'center' }]} numberOfLines={1}>
            {canvas?.title || '文档画布'}
          </Text>
          <LinkButton
            label={busy ? '处理中…' : '保存'}
            disabled={busy || !dirty}
            press={() => act('save')}
          />
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 12, paddingBottom: 48 }}
        >
          {!!error && (
            <>
              <Text style={s.note}>{error}</Text>
              <LinkButton
                label="重新载入服务端版本"
                disabled={busy}
                press={() =>
                  confirm('用服务端版本替换本地文稿？', () =>
                    run(async () => load(await client!.canvas(id))),
                  )
                }
              />
            </>
          )}
          {canvas && (
            <>
              <Text style={s.note}>
                版本 {canvas.revision}
                {dirty ? ' · 未保存' : ''}
              </Text>
              {!!canvas.sourceResourceId && (
                <>
                  <Resource
                    name={source?.fileName || '原文'}
                    path={
                      '/api/chat/resources/' + encodeURIComponent(canvas.sourceResourceId) + '/content'
                    }
                  />
                  <View style={[s.row, { gap: 14 }]}>
                    <Text style={s.note}>引用原文页码</Text>
                    <TextInput
                      keyboardType="number-pad"
                      value={pageNumber}
                      onChangeText={(value) => setPageNumber(value.replace(/[^0-9]/g, ''))}
                      maxLength={5}
                      style={[input, { width: 90 }]}
                    />
                  </View>
                </>
              )}
              <TextInput
                multiline
                textAlignVertical="top"
                editable={!busy}
                value={text}
                onChangeText={setText}
                onSelectionChange={(e) => select(e.nativeEvent.selection)}
                placeholder="在这里写文稿，或从下方导入已处理的文档"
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
                    disabled={busy || !text.trim() || (a === 'quote' && !!Object.keys(decisions).length)}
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
          <Text style={s.label}>文档任务 · {tasks.length}</Text>
          {tasks.map((t) => (
            <View key={t.taskId} style={[s.card, { gap: 6, padding: 14 }]}>
              <Text style={s.label}>{t.fileName}</Text>
              <Text style={s.note}>{t.detail || status(t.status)}</Text>
              {t.downloadUrl && <Resource path={t.downloadUrl} name={t.fileName} />}
              {t.released && t.kind !== 'GENERATE' && canvas && (
                <LinkButton
                  label="导入到空白画布"
                  disabled={busy || !!text || dirty}
                  press={() => act('import', t.taskId)}
                />
              )}
              {['FAILED', 'BUDGET_EXHAUSTED'].includes(t.status) && (
                <LinkButton
                  label="保留进度继续处理"
                  disabled={busy}
                  press={() => taskAction(t, 'CONTINUE')}
                />
              )}
              {t.resumeStatus === 'NEEDS_RESUME' && t.released && !t.continuationCancelled && (
                <LinkButton label="继续原对话" disabled={busy} press={() => taskAction(t, 'RESUME')} />
              )}
              {!t.continuationCancelled &&
                ['PARSING', 'QUEUED', 'OCR_RUNNING', 'VERIFYING', 'GENERATING'].includes(t.status) && (
                  <LinkButton
                    label="取消任务"
                    disabled={busy}
                    press={() => confirm('取消此任务？', () => taskAction(t, 'CANCEL'))}
                  />
                )}
              {t.kind === 'PARSE' &&
                ['WAITING_CONFIRMATION', 'VERIFICATION_FAILED', 'FAILED', 'BUDGET_EXHAUSTED'].includes(
                  t.status,
                ) && (
                  <LinkButton
                    label="重新识别"
                    disabled={busy}
                    press={() => confirm('按原设置重新识别？', () => taskAction(t, 'REOCR'))}
                  />
                )}
              {t.status === 'WAITING_CONFIRMATION' && !review && (
                <LinkButton
                  label="核对识别结果"
                  disabled={busy}
                  press={() => run(async () => setReview(await client!.review(id, t)))}
                />
              )}
              {review?.taskId === t.taskId && review && (
                <>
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
                        setTasks((rows) => rows.map((row) => (row.taskId === t.taskId ? result : row)));
                        setReview(undefined);
                        setDecisions({});
                      })
                    }
                  />
                  <LinkButton
                    label="取消核对"
                    disabled={busy}
                    press={() => {
                      setReview(undefined);
                      setDecisions({});
                    }}
                  />
                </>
              )}
            </View>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
