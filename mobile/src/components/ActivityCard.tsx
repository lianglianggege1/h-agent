import { useState, useEffect } from 'react';
import { Alert, Text, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Brain, ChevronDown, ChevronRight, Wrench, Network } from 'lucide-react-native';
import { useStore } from '../store';
import {
  problem,
  status,
  type Proposal,
  type Activity,
  type Child,
  type CardContent,
  type Chart,
} from '../model';
import { ChartPlot } from './ChartPlot';
import { ProposalControls } from './ProposalControls';
import { OrderCard } from './OrderCard';
import { Resource } from './Resource';
import { c, s, Tap } from './ui';

export function ProcessCard({ data, live = false }: { data: CardContent; live?: boolean }) {
  const [expanded, toggle] = useState<boolean>();
  const { entries = [], steps = [], startedAt, processEndedAt } = data;
  const working = live && !data.answerStarted && !processEndedAt;
  const open = expanded ?? working;
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [working]);
  const elapsed =
    (data.elapsedBeforeMs ?? 0) +
    (startedAt && (working || processEndedAt) ? Math.max(0, (processEndedAt ?? now) - startedAt) : 0);
  const outcome: Record<string, string> = {
    FAILED: '执行出错',
    CANCELLED: '已停止',
    INTERRUPTED: '执行中断',
    PAUSED: '已暂停',
    WAITING_APPROVAL: '等待确认',
    BLOCKED: '请求被拦截',
  };
  const label = outcome[data.status ?? ''] || (working ? '思考中…' : '思考过程');

  const sequence = [
    ...entries,
    ...steps
      .filter((step) => !entries.some((e) => e.stepId === step.id))
      .map((step) => ({ id: step.id, type: 'step' as const, stepId: step.id })),
  ];
  if (!sequence.length && !data.reasoning && !working && !outcome[data.status ?? '']) return null;
  return (
    <View style={{ borderRadius: 16, paddingHorizontal: 14, backgroundColor: c.base }}>
      <Tap style={[s.row, { gap: 8, paddingVertical: 12 }]} onPress={() => toggle(!open)}>
        <Brain size={17} color={c.purple} />
        <Text style={[s.link, s.grow]}>
          {label}
          {elapsed > 0 ? ' · ' + (elapsed / 1000).toFixed(1) + ' 秒' : ''}
          {steps.length ? ' · ' + steps.length + ' 步' : ''}
        </Text>
        {open ? <ChevronDown size={16} color={c.muted} /> : <ChevronRight size={16} color={c.muted} />}
      </Tap>
      {open && (
        <View
          style={{
            gap: 11,
            marginBottom: 14,
            borderLeftWidth: 2,
            borderLeftColor: '#DCD9FB',
            paddingLeft: 12,
          }}
        >
          {!!data.reasoning && !entries.some((e) => e.type === 'reasoning') && (
            <Text selectable style={s.note}>
              {data.reasoning}
            </Text>
          )}
          {sequence.map((entry) => {
            if (entry.type === 'reasoning')
              return (
                <Text selectable style={[s.note, { fontSize: 14, lineHeight: 22 }]} key={entry.id}>
                  {entry.chunks?.join('')}
                </Text>
              );
            const step = steps.find((item) => item.id === entry.stepId);
            if (!step) return null;
            return (
              <View key={entry.id} style={{ gap: 5 }}>
                <View style={[s.row, { gap: 6 }]}>
                  <Wrench size={14} color={c.muted} />
                  <Text style={[s.note, s.grow, { color: c.ink }]}>{step.name}</Text>
                  <Text style={s.note}>{status(step.status.toUpperCase())}</Text>
                </View>
                {!!step.arguments && (
                  <Text selectable style={s.note}>
                    {JSON.stringify(step.arguments, null, 2)}
                  </Text>
                )}
                {!!step.result && (
                  <Text selectable style={s.note}>
                    {step.result}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

export function ChildLink({ item, root, compact }: { item: Child; root?: string; compact?: boolean }) {
  return (
    <Tap
      style={[s.row, s.card, { padding: compact ? 9 : 14, gap: 10 }]}
      onPress={() =>
        router.push({
          pathname: '/chat',
          params: {
            id: item.sessionId,
            name: item.displayName,
            mode: 'child',
            root,
            retry: item.status === 'FAILED' ? item.assignment : undefined,
          },
        })
      }
    >
      <Network color={c.mint} size={17} />
      <View style={compact ? undefined : s.grow}>
        <Text style={s.link}>
          {item.displayName} · {item.status === 'AVAILABLE' ? '可对话' : status(item.status)}
        </Text>
        {!compact && (
          <Text style={s.note} numberOfLines={2}>
            {item.assignment}
          </Text>
        )}
      </View>
      <ChevronRight size={17} color={c.muted} />
    </Tap>
  );
}

export function ChartCard({ chart }: { chart: Chart }) {
  const table = chart.table;
  const series = chart.option?.series;
  return (
    <View style={[s.card, { padding: 14, gap: 8 }]}>
      <Text style={s.label}>{chart.title}</Text>
      <ChartPlot chart={chart} />
      {!!chart.source && <Text style={s.note}>{chart.source}</Text>}
      {table ? (
        <ScrollView horizontal>
          <View>
            {[table.columns, ...table.rows].map((row, i) => (
              <View key={i} style={[s.row, { backgroundColor: i % 2 ? 'white' : c.base }]}>
                {row.map((value, j) => (
                  <Text
                    selectable
                    key={j}
                    style={[s.note, { width: 110, padding: 6, color: i ? c.ink : c.purple }]}
                  >
                    {String(value ?? '—')}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      ) : (
        Array.isArray(series) &&
        series.map((line, i) => (
          <Text key={i} selectable style={s.note}>
            {String(line?.name ?? '')} {JSON.stringify(line?.data)}
          </Text>
        ))
      )}
    </View>
  );
}

export function ActivityCard({
  card,
  root,
  sync,
  documents,
  live,
  latest,
  submit,
  reference,
}: {
  card: Activity;
  root?: string;
  sync: () => void;
  documents?: () => void;
  live: boolean;
  latest: boolean;
  submit?: (text: string) => void;
  reference: (text: string) => void;
}) {
  const { content: data, activityType: type } = card;
  const { plan, order, chart, task, proposal } = data;
  if (type === 'h-agent.progress')
    return <ProcessCard data={data} live={live && data.status === 'RUNNING'} />;
  if (type === 'h-agent.reasoning') return <ProcessCard data={{ reasoning: data.text }} />;
  if (type === 'h-agent.assignment')
    return (
      <Text selectable style={s.note}>
        父助手的委托 · {data.text}
      </Text>
    );
  if (plan)
    return (
      <View style={[s.card, { padding: 16, gap: 12 }]}>
        <Text style={s.link}>
          执行计划 · 第 {plan.version} 版 · {status(plan.state)}
        </Text>
        <Text style={s.label}>{plan.goal}</Text>
        <Text style={s.note}>{plan.deliverable}</Text>
        {plan.steps.map((step, i) => (
          <View key={step.id}>
            <Text style={s.text}>
              {i + 1}. {step.title}
            </Text>
            <Text selectable style={s.note}>
              {status(step.status)} · {step.blocker || step.result || step.expected}
            </Text>
            {!!step.artifact && (
              <Resource name={step.artifact.fileName} path={step.artifact.downloadUrl} />
            )}
          </View>
        ))}
        {latest && plan.state !== 'COMPLETED' && (
          <Tap
            style={s.btn}
            disabled={!submit}
            onPress={() => submit?.('继续执行计划（版本 ' + plan.version + '）')}
          >
            <Text style={[s.label, { color: 'white' }]}>
              {plan.state === 'DRAFT' ? '开始执行' : '继续执行'}
            </Text>
          </Tap>
        )}
      </View>
    );
  if (data.subagent) return <ChildLink item={data.subagent} root={root} />;
  if (order)
    return (
      <OrderCard
        order={order}
        ticketId={data.ticketId}
        decisionId={data.decisionId}
        sync={sync}
        reference={reference}
        thread={data.threadId}
        generation={data.generation}
        disabled={live}
      />
    );
  if (chart) return <ChartCard chart={chart} />;
  if (proposal) return <ProposalCard proposal={proposal} />;
  if (task)
    return (
      <View style={[s.card, { padding: 14, gap: 6 }]}>
        <Text style={s.label}>{task.fileName}</Text>

        <Text style={s.note}>
          {status(task.status || '')} · {task.detail}
        </Text>
        {documents && (
          <Tap onPress={documents}>
            <Text style={s.link}>查看文档任务与画布</Text>
          </Tap>
        )}
      </View>
    );
  return null;
}

export function ProposalCard({ proposal }: { proposal: Proposal }) {
  const { client, refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Proposal>();
  const [editing, setEditing] = useState(false);
  const p =
    result &&
    proposal.status === 'PENDING' &&
    (!proposal.updatedAt || !result.updatedAt || result.updatedAt >= proposal.updatedAt)
      ? result
      : proposal;
  const labels: Record<string, string> = {
    CREATE: '创建',
    UPDATE: '修改',
    DELETE: '删除',
    ENABLE: '启用',
    DISABLE: '停用',
  };
  const action = labels[p.action] ?? p.action;
  async function decide(confirm: boolean) {
    if (!client || busy) return;
    setBusy(true);
    try {
      setResult(await client.decideProposal(p.id, confirm, p.updatedAt));
      void refresh();
    } catch (e) {
      Alert.alert('处理失败', problem(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={[s.card, { padding: 16, gap: 10 }]}>
      <Text style={s.link}>
        自动化提案 · {action} · {status(p.status)}
      </Text>
      <Text style={s.label}>{p.name}</Text>
      <Text style={s.text}>{p.instruction}</Text>
      <Text style={s.note}>
        {p.cronExpression} {p.zoneId}
      </Text>
      {p.status === 'PENDING' && (
        <ProposalControls
          proposal={p}
          save={setResult}
          busy={busy}
          setBusy={setBusy}
          editing={editing}
          setEditing={setEditing}
        />
      )}
      {p.status === 'PENDING' && !editing && (
        <View style={s.between}>
          <Tap
            disabled={busy}
            onPress={() =>
              Alert.alert('放弃提案？', p.name, [
                { text: '返回' },
                { text: '放弃', onPress: () => void decide(false) },
              ])
            }
          >
            <Text style={s.note}>放弃</Text>
          </Tap>
          <Tap
            disabled={busy}
            onPress={() =>
              Alert.alert('确认' + action + '自动化任务？', p.name, [
                { text: '返回' },
                { text: '确认', onPress: () => void decide(true) },
              ])
            }
          >
            <Text style={s.link}>确认{action}</Text>
          </Tap>
        </View>
      )}
    </View>
  );
}
