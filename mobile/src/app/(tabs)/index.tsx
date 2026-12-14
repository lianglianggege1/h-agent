import { Fragment } from 'react';
import { Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowUpRight, Layers3, Image as Picture, Paperclip } from 'lucide-react-native';
import { router } from 'expo-router';
import Svg, { Ellipse, Circle } from 'react-native-svg';
import { useStore } from '../../store';
import { group } from '../../model';
import {
  s,
  c,
  Logo,
  Page,
  Tap,
  Section,
  SessionRow,
  TaskRow,
  ApprovalRow,
  Empty,
} from '../../components/ui';

function Orbit() {
  return (
    <Svg
      width={206}
      height={178}
      viewBox="0 0 206 178"
      style={{ position: 'absolute', right: -28, top: -32 }}
      pointerEvents="none"
    >
      {Array.from({ length: 18 }, (_, i) => (
        <Ellipse
          key={i}
          cx={113}
          cy={84}
          rx={87}
          ry={34 + i * 1.3}
          rotation={i * 5 - 54}
          origin="113, 84"
          stroke="#C2C4FF"
          strokeOpacity={0.42}
          strokeWidth={0.85}
          fill="none"
        />
      ))}
      <Circle cx={71} cy={55} r={5} fill="#9CFFDE" />
      <Circle cx={156} cy={123} r={3} fill="white" />
    </Svg>
  );
}
export default function Home() {
  const { sessions, approvals, tasks, error, busy } = useStore();
  const running = tasks.filter((t) => group(t.status) === '进行中');
  const waiting = tasks.filter((t) => group(t.status) === '待确认');
  const count = approvals.length + waiting.length;
  const now = new Date();
  const greeting =
    now.getHours() < 6
      ? '夜深了'
      : now.getHours() < 12
        ? '上午好'
        : now.getHours() < 18
          ? '下午好'
          : '晚上好';
  return (
    <Page>
      <View style={s.between}>
        <View style={s.row}>
          <Logo />
          <Text style={s.h2}>H Agent</Text>
        </View>
        <Text style={s.note}>
          {now.getMonth() + 1} 月 {now.getDate()} 日 周{'日一二三四五六'[now.getDay()]}
        </Text>
      </View>
      <View style={{ gap: 5, marginTop: 7 }}>
        <Text style={s.title} numberOfLines={1} adjustsFontSizeToFit>
          {greeting}，今天想做什么？
        </Text>
        <Text style={s.note}>
          {error
            ? '部分数据暂时不可用'
            : busy
              ? '正在同步工作台…'
              : (count ? count + ' 件事等你确认' : '暂无待确认事项') +
                '   ·   ' +
                running.length +
                ' 项任务进行中'}
        </Text>
      </View>
      <LinearGradient
        colors={['#4036BC', '#6457EB', '#9084FC']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.75 }}
        style={{ padding: 18, borderRadius: 25, gap: 24, overflow: 'hidden' }}
      >
        <Orbit />
        <Tap onPress={() => router.push('/chat')} style={{ gap: 6, paddingVertical: 4 }}>
          <Text style={{ color: 'white', fontSize: 23, fontWeight: '700' }}>交给 H Agent</Text>
          <Text style={[s.note, { color: '#E8E7FF' }]}>问个问题，或者安排一项任务</Text>
        </Tap>
        <Tap
          onPress={() => router.push('/chat')}
          style={[
            s.between,
            { backgroundColor: 'white', padding: 8, paddingLeft: 15, borderRadius: 17 },
          ]}
        >
          <Text style={{ fontSize: 15, color: c.muted }}>开始新对话…</Text>
          <View style={[s.circle, { width: 36, height: 36, backgroundColor: c.purple }]}>
            <ArrowUpRight size={21} color="white" />
          </View>
        </Tap>
      </LinearGradient>
      <View style={s.row}>
        {(
          [
            ['图片提问', Picture, 'photo'],
            ['读文件', Paperclip, 'file'],
            ['协作任务', Layers3, 'team'],
          ] as const
        ).map(([label, Icon, mode]) => (
          <Tap
            key={mode}
            style={[
              s.card,
              s.grow,
              { alignItems: 'center', paddingVertical: 14, gap: 8, borderRadius: 17 },
            ]}
            onPress={() => router.push({ pathname: '/chat', params: { mode } })}
          >
            <Icon size={22} color={c.purple} />
            <Text style={[s.note, { fontWeight: '600', color: c.ink }]}>{label}</Text>
          </Tap>
        ))}
      </View>
      {!!(count + running.length) && (
        <Section title="工作动态" more={() => router.navigate('/tasks')}>
          <View style={s.card}>
            {approvals.slice(0, 2).map((a) => (
              <ApprovalRow key={a.approvalId} item={a} />
            ))}
            {[...waiting, ...running].slice(0, 2).map((t) => (
              <TaskRow key={t.kind + t.id} item={t} />
            ))}
          </View>
        </Section>
      )}
      <Section title="最近对话" more={() => router.navigate('/chats')}>
        {sessions.length ? (
          <View style={s.card}>
            {sessions.slice(0, 4).map((item, i) => (
              <Fragment key={item.sessionId}>
                {i > 0 && <View style={s.line} />}
                <SessionRow item={item} />
              </Fragment>
            ))}
          </View>
        ) : (
          <Empty text="开始对话后，你可以在这里继续。" />
        )}
      </Section>
    </Page>
  );
}
