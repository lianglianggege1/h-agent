import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import {
  Alert,
  Text,
  View,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { getDocumentAsync } from 'expo-document-picker';
import { useStore } from '../store';
import { problem, status, type AgentNode, type Prompt, type Knowledge } from '../model';
import { Tap, s, c } from './ui';

function Branch({ node }: { node: AgentNode }) {
  const [open, setOpen] = useState(true);
  return (
    <View style={{ borderLeftWidth: 2, borderColor: c.pale, paddingLeft: 10, gap: 6 }}>
      <Tap onPress={() => setOpen(!open)} style={{ paddingVertical: 8 }}>
        <Text style={s.label}>
          {open ? '− ' : '＋ '}
          {node.name}
        </Text>
      </Tap>
      {open && (
        <>
          <Text style={s.note}>
            {[node.topology, node.description, node.condition].filter(Boolean).join(' · ')}
          </Text>
          {!!node.inputKeys?.length && <Text style={s.note}>输入 · {node.inputKeys.join('、')}</Text>}
          {!!node.outputKey && <Text style={s.note}>输出 · {node.outputKey}</Text>}
          {node.children?.map((child) => (
            <Branch key={child.nodeId} node={child} />
          ))}
        </>
      )}
    </View>
  );
}
export type Section = '知识库' | '提示词管理' | '助手拓扑';
export function ChatSettings({
  section,
  agentId,
  start,
  promptId,
  dismissRef,
  back,
}: {
  section: Section;
  agentId: string;
  start: (prompt: Prompt) => void;
  promptId?: number | null;
  dismissRef: Ref<() => void>;
  back: () => void;
}) {
  const { client } = useStore();
  const [prompts, update] = useState<Prompt[]>([]);
  const [loading, setLoading] = useState(true);
  const [docs, setDocs] = useState<Knowledge[]>([]);
  const [topology, setTopology] = useState<AgentNode>();
  const [editor, edit] = useState<{
    id?: number;
    name: string;
    content: string;
  }>();
  const [preview, setPreview] = useState<{
    id: number;
    items: { text: string }[];
    more: boolean;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const knowledge = section === '知识库';
  useEffect(() => {
    if (!client) return;
    let active = true;
    const read = async () => {
      try {
        if (section === '提示词管理') {
          const rows = await client.prompts();
          if (active) update(rows);
        } else if (knowledge) {
          const rows = await client.knowledge();
          if (active) setDocs(rows);
        } else {
          const graph = await client.topology(agentId);
          if (active) setTopology(graph.root);
        }
      } catch (e) {
        if (active) setError(problem(e));
      } finally {
        if (active) setLoading(false);
      }
    };
    void read();
    return () => {
      active = false;
    };
  }, [agentId, client, knowledge, section]);
  function dismiss() {
    if (busy) return;
    if (!editor) return back();
    Alert.alert('放弃本次编辑？', '', [
      { text: '继续编辑' },
      { text: '放弃', onPress: () => edit(undefined) },
    ]);
  }
  useImperativeHandle(dismissRef, () => dismiss);
  if (!client) return null;
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(problem(e));
      Alert.alert('操作失败', problem(e));
    } finally {
      setBusy(false);
    }
  }
  function remove(id: number, title: string) {
    Alert.alert(
      '删除「' + title + '」？',
      knowledge ? '文件及对应的知识库向量都将被移除。' : '这会同时影响电脑端。',
      [
        { text: '返回', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () =>
            run(async () => {
              if (knowledge) {
                await client!.deleteKnowledge(id);
                setDocs(await client!.knowledge());
                setPreview(undefined);
              } else {
                await client!.deletePrompt(id);
                update(await client!.prompts());
              }
            }),
        },
      ],
    );
  }
  function button(label: string, press: () => void) {
    return (
      <Tap style={{ paddingVertical: 10 }} disabled={busy} onPress={press}>
        <Text style={[s.link, label === '删除' && { color: c.red }]}>{label}</Text>
      </Tap>
    );
  }
  function segments(id: number, append = false) {
    void run(async () => {
      const old = append && preview?.id === id ? preview.items : [];
      const page = await client!.segments(id, old.length);
      setPreview({ id, items: [...old, ...page], more: page.length === 20 });
    });
  }
  const field = {
    ...s.text,
    backgroundColor: c.base,
    padding: 14,
    borderRadius: 14,
  };
  return (
    <KeyboardAvoidingView style={s.grow} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={[s.between, { paddingVertical: 8 }]}>
        <Tap label="返回" disabled={busy} style={[s.circle, { marginLeft: -12 }]} onPress={dismiss}>
          <ChevronLeft size={25} color={c.ink} />
        </Tap>
        <Text style={[s.h2, s.grow]}>{section}</Text>
        <Text style={s.note}>{busy || loading ? '同步中…' : ''}</Text>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 14, paddingBottom: 40 }}
      >
        {!!error && <Text style={[s.note, { color: c.red }]}>{error}</Text>}
        {section === '助手拓扑' ? (
          topology ? (
            <Branch node={topology} />
          ) : (
            !error && <Text style={s.note}>正在获取助手结构…</Text>
          )
        ) : editor ? (
          <>
            <TextInput
              style={field}
              editable={!busy}
              placeholder={knowledge ? '标题' : '提示词名称'}
              value={editor.name}
              onChangeText={(name) => edit({ ...editor, name })}
            />
            <TextInput
              style={[field, { height: 240 }]}
              editable={!busy}
              multiline
              textAlignVertical="top"
              placeholder={knowledge ? '知识内容' : '输入系统提示词'}
              value={editor.content}
              onChangeText={(content) => edit({ ...editor, content })}
            />
            {button('保存', () =>
              run(async () => {
                const { id, name, content } = editor;
                if (!name.trim() || !content.trim()) throw Error('请填写名称和内容');
                if (knowledge) {
                  await client.manual(name.trim(), content.trim());
                  edit(undefined);
                  setDocs(await client.knowledge());
                } else {
                  await client.savePrompt(name.trim(), content, id);
                  edit(undefined);
                  update(await client.prompts());
                }
              }),
            )}
          </>
        ) : (
          <>
            <View style={s.between}>
              {button(knowledge ? '手动录入' : '新增提示词', () => edit({ name: '', content: '' }))}
              {knowledge &&
                button('上传文件', () =>
                  run(async () => {
                    const result = await getDocumentAsync({
                      copyToCacheDirectory: true,
                    });
                    if (result.canceled) return;
                    await client.uploadKnowledge(result.assets[0]);
                    setDocs(await client.knowledge());
                  }),
                )}
              {button('刷新', () =>
                run(async () => {
                  if (knowledge) setDocs(await client.knowledge());
                  else update(await client.prompts());
                }),
              )}
            </View>
            {!loading && !error && !(knowledge ? docs : prompts).length && (
              <Text style={s.note}>
                {knowledge
                  ? '知识库还是空的，可以上传文件或手动录入。'
                  : '还没有提示词，点击上方新增。'}
              </Text>
            )}
            {knowledge
              ? docs.map((d) => (
                  <View key={d.id} style={[s.card, { padding: 14, gap: 8 }]}>
                    <Text style={s.label}>{d.fileName}</Text>
                    <Text style={s.note}>
                      {d.errorMsg || status(d.status)} · {d.segmentCount ?? 0} 个片段
                    </Text>
                    <View style={s.between}>
                      {preview?.id === d.id
                        ? button('收起', () => setPreview(undefined))
                        : button('查看片段', () => segments(d.id))}
                      {button('删除', () => remove(d.id, d.fileName))}
                    </View>
                    {preview?.id === d.id && (
                      <>
                        {!preview.items.length && <Text style={s.note}>暂无片段</Text>}
                        {preview.items.map((row, i) => (
                          <Text key={i} selectable style={s.text}>
                            {row.text}
                          </Text>
                        ))}
                        {preview.more && button('更多片段', () => segments(d.id, true))}
                      </>
                    )}
                  </View>
                ))
              : prompts.map((p) => (
                  <View key={p.id} style={[s.card, { padding: 14, gap: 8 }]}>
                    <View style={s.between}>
                      <Text style={[s.label, s.grow]}>
                        {p.name}
                        {p.id === promptId ? ' · 当前' : p.isDefault ? ' · 默认' : ''}
                      </Text>
                      {button('新对话', () => start(p))}
                    </View>
                    <Text style={s.note} numberOfLines={3}>
                      {p.content}
                    </Text>
                    <View style={s.between}>
                      {button('编辑', () => edit({ ...p, content: p.content ?? '' }))}
                      {!p.isDefault &&
                        button('设为默认', () =>
                          run(async () => {
                            await client.defaultPrompt(p.id);
                            update(await client.prompts());
                          }),
                        )}
                      {button('删除', () => remove(p.id, p.name))}
                    </View>
                  </View>
                ))}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
