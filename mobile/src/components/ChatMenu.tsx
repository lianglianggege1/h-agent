import { useRef, useState } from 'react';
import { Alert, Modal, View, Text, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  BookOpen,
  ChevronRight,
  MessagesSquare,
  Network,
  RefreshCw,
  SquarePen,
  TextQuote,
  X,
} from 'lucide-react-native';
import { useStore } from '../store';
import { s, c, Tap } from './ui';
import { ChatSettings, type Section } from './ChatSettings';
import { Avatar } from './Directory';

type Current = {
  agentId: string;
  title: string;
  runtime?: string;
  name: string;
  promptId?: number | null;
  dirty: boolean;
  sync?: () => void;
};

export function ChatMenu({
  close,
  ...props
}: { close: () => void } & ({ current: Current } | { section: Section })) {
  const { demo } = useStore();
  const [section, setSection] = useState<Section | undefined>(
    'section' in props ? props.section : undefined,
  );
  const current = 'current' in props ? props.current : undefined;
  const dismiss = useRef<() => void>(null);
  function leave(open: () => void) {
    const go = () => {
      close();
      open();
    };
    if (!current?.dirty) return go();
    Alert.alert('离开当前对话？', '未发送的草稿和附件选择将丢失。', [
      { text: '继续编辑', style: 'cancel' },
      { text: '离开', onPress: go },
    ]);
  }
  const links =
    current?.agentId === 'standard-chat'
      ? ([
          ['知识库', BookOpen],
          ['提示词管理', TextQuote],
        ] as const)
      : ([['助手拓扑', Network]] as const);

  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={() => (section ? dismiss.current?.() : close())}
    >
      {section ? (
        <SafeAreaView style={[s.grow, { backgroundColor: 'white', paddingHorizontal: 19 }]}>
          <ChatSettings
            section={section}
            agentId={current?.agentId ?? 'standard-chat'}
            promptId={current?.promptId}
            dismissRef={dismiss}
            back={() => (current ? setSection(undefined) : close())}
            start={(prompt) =>
              leave(() => {
                const target = {
                  pathname: '/chat' as const,
                  params: {
                    name: prompt.name,
                    agentId: 'standard-chat',
                    promptId: String(prompt.id),
                  },
                };
                if (current) router.replace(target);
                else router.push(target);
              })
            }
          />
        </SafeAreaView>
      ) : (
        current && (
          <View
            style={[
              s.grow,
              {
                backgroundColor: 'rgba(19,23,47,0.32)',
                justifyContent: 'flex-end',
              },
            ]}
          >
            <Tap label="收起菜单" onPress={close} style={s.grow}>
              <View />
            </Tap>
            <SafeAreaView
              edges={['bottom', 'left', 'right']}
              style={{
                backgroundColor: 'white',
                borderTopLeftRadius: 26,
                borderTopRightRadius: 26,
                maxHeight: '85%',
              }}
            >
              <ScrollView
                contentContainerStyle={{
                  paddingHorizontal: 21,
                  paddingTop: 20,
                  paddingBottom: 16,
                }}
              >
                <View style={s.row}>
                  <Avatar id={current.agentId} />
                  <View style={s.grow}>
                    <Text style={s.label} numberOfLines={1}>
                      {current.title || '新对话'}
                    </Text>
                    <Text style={s.note} numberOfLines={1}>
                      {current.name}
                    </Text>
                  </View>
                  <Tap label="关闭" style={[s.circle, { backgroundColor: c.base }]} onPress={close}>
                    <X size={19} color={c.muted} />
                  </Tap>
                </View>
                <View style={[s.row, { paddingVertical: 18, gap: 9 }]}>
                  {(
                    [
                      ['全部对话', MessagesSquare, () => leave(() => router.dismissTo('/chats'))],
                      [
                        '新对话',
                        SquarePen,
                        () =>
                          leave(() =>
                            router.replace({
                              pathname: '/chat',
                              params: {
                                agentId: current.agentId,
                                name: current.name,
                                runtime: current.runtime,
                                promptId: current.promptId?.toString(),
                              },
                            }),
                          ),
                      ],
                      [
                        '同步会话',
                        RefreshCw,
                        current.sync
                          ? () => {
                              close();
                              current.sync?.();
                            }
                          : undefined,
                      ],
                    ] as const
                  ).map(([label, Icon, action]) => (
                    <Tap
                      key={label}
                      onPress={() => action?.()}
                      disabled={!action}
                      style={[
                        s.grow,
                        {
                          backgroundColor: c.base,
                          borderRadius: 16,
                          alignItems: 'center',
                          paddingVertical: 14,
                          gap: 7,
                        },
                      ]}
                    >
                      <Icon size={21} color={c.purple} />
                      <Text style={[s.note, { color: c.ink, fontWeight: '500' }]}>{label}</Text>
                    </Tap>
                  ))}
                </View>
                {!demo &&
                  links.map(([label, Icon]) => (
                    <Tap
                      key={label}
                      onPress={() => setSection(label)}
                      style={[
                        s.row,
                        {
                          minHeight: 54,
                          borderTopWidth: 0.5,
                          borderColor: c.line,
                        },
                      ]}
                    >
                      <Icon color={c.muted} size={20} />
                      <Text style={[s.grow, s.text]}>{label}</Text>
                      <ChevronRight size={17} color={c.muted} />
                    </Tap>
                  ))}
              </ScrollView>
            </SafeAreaView>
          </View>
        )
      )}
    </Modal>
  );
}
