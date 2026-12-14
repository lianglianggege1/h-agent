import { Text, View, Alert } from 'react-native';
import { useStore } from '../../store';
import { s, c, Page, Logo, Tap, Section } from '../../components/ui';
import { problem } from '../../model';
export default function Profile() {
  const { account, client, change, demo, refresh, busy } = useStore();
  async function logout() {
    try {
      void client?.logout().catch(() => {});
      await change(null);
    } catch (e) {
      Alert.alert('退出失败', problem(e));
    }
  }
  return (
    <Page>
      <Text style={s.title}>我的</Text>
      <View style={[s.card, s.row, { padding: 18 }]}>
        <Logo size={54} />
        <View style={s.grow}>
          <Text style={s.label}>{account?.email}</Text>
          <Text style={s.note}>{demo ? '体验数据仅保留在本次会话' : account?.origin}</Text>
        </View>
      </View>
      <Section title="工作台">
        <View style={[s.card, { padding: 18, gap: 12 }]}>
          <Text style={s.text}>
            {demo
              ? '体验模式下的对话和审批均为模拟，文件不会上传。'
              : '会话和任务来自个人服务。回到前台时自动同步，也可以在首页下拉刷新。'}
          </Text>
          <Tap onPress={refresh} disabled={busy} style={{ paddingVertical: 8 }}>
            <Text style={s.link}>{busy ? '正在同步…' : '立即同步'}</Text>
          </Tap>
        </View>
      </Section>
      <Tap style={[s.btn, { backgroundColor: 'white' }]} onPress={logout}>
        <Text style={[s.label, { color: c.red }]}>{demo ? '退出体验，连接服务' : '退出登录'}</Text>
      </Tap>
      <Text style={[s.note, { textAlign: 'center' }]}>H Agent · 2.0.0</Text>
    </Page>
  );
}
