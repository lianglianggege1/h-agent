import { Fragment, useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { group } from '../../model';
import { useStore } from '../../store';
import { s, c, Page, Section, Tap, ApprovalRow, TaskRow, Empty } from '../../components/ui';
export default function Tasks() {
  const { approvals, tasks } = useStore();
  const [filter, set] = useState('全部');
  const pending = filter === '全部' || filter === '待确认' ? approvals : [];
  const items = tasks.filter((t) => filter === '全部' || group(t.status) === filter);
  return (
    <Page>
      <Text style={s.title}>任务</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
        {['全部', '待确认', '进行中', '已完成', '其他'].map((f) => (
          <Tap
            key={f}
            onPress={() => set(f)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 10,
              borderRadius: 24,
              backgroundColor: f === filter ? c.ink : 'white',
            }}
          >
            <Text style={[s.note, { color: f === filter ? 'white' : c.muted, fontWeight: '600' }]}>
              {f}
            </Text>
          </Tap>
        ))}
      </ScrollView>
      {pending.length > 0 && (
        <Section title={'操作审批 · ' + pending.length}>
          <View style={s.card}>
            {pending.map((a) => (
              <ApprovalRow item={a} key={a.approvalId} />
            ))}
          </View>
        </Section>
      )}
      {items.length > 0 && (
        <Section title="任务记录">
          <View style={s.card}>
            {items.map((t, i) => (
              <Fragment key={t.kind + t.id}>
                {i > 0 && <View style={s.line} />}
                <TaskRow item={t} />
              </Fragment>
            ))}
          </View>
        </Section>
      )}
      {!items.length && !pending.length && <Empty text="这里暂时没有任务" />}
    </Page>
  );
}
