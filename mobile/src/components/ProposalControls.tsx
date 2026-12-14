import { useEffect, useState } from 'react';
import { View, Text, TextInput, ScrollView, Alert } from 'react-native';
import { type Proposal, type Trial, problem, status } from '../model';
import { useStore } from '../store';
import { s, c, Tap } from './ui';

export function ProposalControls({
  proposal: p,
  save,
  busy,
  setBusy,
  editing,
  setEditing,
}: {
  proposal: Proposal;
  save: (value: Proposal) => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
  editing: boolean;
  setEditing: (v: boolean) => void;
}) {
  const { client, sessions } = useStore();
  const [draft, setDraft] = useState({
    instruction: '',
    cronExpression: '',
    zoneId: '',
    executionSessionId: '',
  });
  const [trial, setTrial] = useState<Trial>();
  const [error, setError] = useState('');
  const active = trial && ['QUEUED', 'RUNNING'].includes(trial.status) ? trial.id : null;
  useEffect(() => {
    if (!client || !active) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await client!.trial(active!);
        if (disposed) return;
        setTrial(next);
        if (['QUEUED', 'RUNNING'].includes(next.status)) timer = setTimeout(poll, 2000);
      } catch (e) {
        if (!disposed) {
          setError(problem(e));
          setTrial(undefined);
        }
      }
    }
    timer = setTimeout(poll, 2000);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [active, client]);
  async function act(trialOnly: boolean) {
    if (!client || !p.updatedAt || busy) return;
    setBusy(true);
    setError('');
    try {
      if (trialOnly) setTrial(await client.tryProposal(p.id, p.updatedAt));
      else {
        const result = await client.editProposal(p.id, { ...draft, revision: p.updatedAt });
        setTrial(undefined);
        save(result);
        setEditing(false);
      }
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  if (!p.updatedAt || !['CREATE', 'UPDATE'].includes(p.action)) return null;
  return (
    <>
      {editing ? (
        <View style={{ gap: 10 }}>
          {(
            [
              ['instruction', '执行指令'],
              ['cronExpression', '运行计划（Cron）'],
              ['zoneId', '时区'],
            ] as const
          ).map(([key, label]) => (
            <View key={key}>
              <Text style={s.note}>{label}</Text>
              <TextInput
                style={s.field}
                multiline={key === 'instruction'}
                editable={!busy}
                value={draft[key]}
                onChangeText={(value) => setDraft({ ...draft, [key]: value })}
              />
            </View>
          ))}
          {p.action === 'CREATE' && (
            <>
              <Text style={s.note}>执行会话</Text>
              <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                {sessions.map((row) => (
                  <Tap
                    disabled={busy}
                    key={row.sessionId}
                    style={{
                      padding: 10,
                      borderRadius: 14,
                      backgroundColor: row.sessionId === draft.executionSessionId ? c.pale : c.base,
                    }}
                    onPress={() => setDraft({ ...draft, executionSessionId: row.sessionId })}
                  >
                    <Text style={s.note}>{row.title}</Text>
                  </Tap>
                ))}
              </ScrollView>
            </>
          )}
          <View style={s.between}>
            <Tap disabled={busy} onPress={() => setEditing(false)}>
              <Text style={s.note}>取消编辑</Text>
            </Tap>
            <Tap disabled={busy} onPress={() => void act(false)}>
              <Text style={s.link}>保存修改</Text>
            </Tap>
          </View>
        </View>
      ) : (
        <View style={s.between}>
          <Tap
            disabled={busy || !!active}
            onPress={() => {
              setDraft({
                instruction: p.instruction ?? '',
                cronExpression: p.cronExpression ?? '',
                zoneId: p.zoneId ?? '',
                executionSessionId: p.executionSessionId ?? p.sourceSessionId ?? '',
              });
              setEditing(true);
            }}
          >
            <Text style={s.link}>编辑提案</Text>
          </Tap>
          <Tap
            disabled={busy || !!active}
            onPress={() =>
              Alert.alert('试跑当前提案？', p.instruction, [
                { text: '取消' },
                { text: '试跑', onPress: () => void act(true) },
              ])
            }
          >
            <Text style={s.link}>试跑当前提案</Text>
          </Tap>
        </View>
      )}
      {!!error && <Text style={[s.note, { color: c.red }]}>{error}</Text>}
      {trial && (
        <Text selectable style={s.text}>
          试跑 · {status(trial.status)} {trial.output || trial.failure}
        </Text>
      )}
    </>
  );
}
