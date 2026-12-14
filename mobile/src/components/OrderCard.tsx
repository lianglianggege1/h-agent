import { useEffect, useRef, useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { useStore } from '../store';
import { problem, status, type Order } from '../model';
import { c, s, Tap } from './ui';

const actions: Record<string, string> = {
  CLAIM: '认领工单',
  PROCESS: '处理订单',
  AUDIT: '审核订单',
  FULFILL: '推进履约',
  PROPOSE_CANCEL: '提出取消方案',
  PROPOSE_RETURN: '申请退货退款',
  PROPOSE_ADDRESS: '修改收货地址',
  PROPOSE_SPECIAL_REFUND: '特批退款方案',
  PROPOSE_REJECT_RETURN: '拒绝退款并寄回',
  RECHECK: '重新检查',
  RETRY_REFUND: '重试退款',
  CONFIRM: '确认方案',
  REJECT: '拒绝方案',
};
export function OrderCard({
  order: initial,
  thread,
  generation,
  reference,
  disabled,
  ticketId,
  decisionId,
  sync,
  sendCard,
}: {
  order: Order;
  thread?: string;
  generation?: string;
  reference: (text: string) => void;
  disabled?: boolean;
  ticketId?: string;
  decisionId?: string;
  sync?: () => void;
  sendCard?: boolean;
}) {
  const { client } = useStore();
  const [latest, setLatest] = useState<Order>();
  const [address, setAddress] = useState<string>();
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const order = latest && latest.revision > initial.revision ? latest : initial;
  async function run(action: string, detail: string) {
    if (!thread || !client || !generation || busy || disabled) return;
    setBusy(true);
    try {
      if (action === 'SEND') {
        await client.referenceOrder(thread, order.id);
        if (mounted.current) sync?.();
        return;
      }
      const read = async () => {
        const payload = await client.orders(thread);
        const item = payload.orders.find((o) => o.id === order.id);
        if (payload.generation !== generation || !item) throw Error('此卡片已失效，请重新选择订单。');
        if (mounted.current) setLatest(item);
        return item;
      };
      const current = await read();
      if (!mounted.current) return;
      if (current.revision !== order.revision) throw Error('订单已变化，请核对最新状态后重试。');
      let job = await client.orderCommand(thread, current, generation, action, detail);
      for (let attempt = 0; attempt < 240; attempt++) {
        if (job.status === 'FAILED' || job.status === 'CANCELLED')
          throw Error(job.errorMessage || '操作未完成');
        if (job.status === 'COMPLETED') {
          await read();
          if (mounted.current) sync?.();
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
        if (!mounted.current) return;
        job = await client.orderJob(job.id);
      }
      throw Error('仍在后台处理，稍后请同步会话。');
    } catch (e) {
      if (mounted.current) Alert.alert('订单提示', problem(e));
    } finally {
      if (mounted.current) {
        setBusy(false);
        setAddress(undefined);
      }
    }
  }
  function ask(action: string, detail = '') {
    if (action === 'PROPOSE_ADDRESS' && address === undefined) {
      setAddress('');
      return;
    }
    const description = order.decisions.find((d) => d.id === detail)?.detail || detail;
    Alert.alert(actions[action] + '？', [order.title, order.id, description].join('\n'), [
      { text: '返回', style: 'cancel' },
      { text: '确定', onPress: () => void run(action, detail) },
    ]);
  }
  const locked = disabled || busy || !generation || !thread;
  return (
    <View style={[s.card, { padding: 14, gap: 11 }]}>
      <Text style={s.label}>
        {order.title} · ¥{(order.amountCents / 100).toFixed(2)}
      </Text>
      <Text style={s.note}>
        {order.id} · {busy ? '正在处理…' : status(order.stage)}
      </Text>
      <Text style={s.note}>
        {[order.payment, order.shipment, order.aftersales]
          .filter((v): v is string => !!v && v !== 'NONE')
          .map(status)
          .join(' · ')}
      </Text>
      {sendCard && (
        <Tap disabled={locked} onPress={() => void run('SEND', '')}>
          <Text style={s.link}>发送订单卡片</Text>
        </Tap>
      )}
      <Tap onPress={() => reference('关联订单：' + order.id)}>
        <Text style={s.link}>引用订单</Text>
      </Tap>
      {order.tickets
        ?.filter((t) => !decisionId && (!ticketId || ticketId === t.id))
        .map((t) => (
          <View key={t.id} style={{ gap: 6 }}>
            <Tap key={t.id} onPress={() => reference('关联订单：' + order.id + '；关联工单：' + t.id)}>
              <Text style={s.link}>
                引用工单 · {t.title} · {status(t.status)}
              </Text>
            </Tap>
            <Text style={s.note}>
              {[t.id, t.owner, t.condition, ...(t.notes ?? [])].filter(Boolean).join(' · ')}
            </Text>
            {t.status !== 'RESOLVED' && t.owner === '未分配' && (
              <Tap disabled={locked} onPress={() => ask('CLAIM', t.id)}>
                <Text style={s.link}>认领工单</Text>
              </Tap>
            )}
          </View>
        ))}
      {order.decisions
        ?.filter((t) => !ticketId && (!decisionId || decisionId === t.id))
        .map((t) => (
          <View key={t.id} style={{ gap: 6 }}>
            <Text style={s.note}>
              {t.detail}
              {t.amountCents ? ' · ¥' + (t.amountCents / 100).toFixed(2) : ''} · {status(t.status)}
            </Text>
            {t.status === 'PENDING' && (
              <View style={s.row}>
                {['REJECT', 'CONFIRM'].map((action) => (
                  <Tap key={action} disabled={locked} onPress={() => ask(action, t.id)}>
                    <Text style={s.link}>{actions[action]}</Text>
                  </Tap>
                ))}
              </View>
            )}
          </View>
        ))}
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        {order.actions
          ?.filter(
            (action) =>
              actions[action] &&
              !decisionId &&
              (!ticketId || ['RECHECK', 'RETRY_REFUND'].includes(action)) &&
              !['REJECT', 'CONFIRM', 'CLAIM'].includes(action),
          )
          .map((action) => (
            <Tap
              key={action}
              disabled={locked}
              onPress={() => ask(action)}
              style={{ backgroundColor: c.pale, borderRadius: 12, padding: 10 }}
            >
              <Text style={s.link}>{actions[action]}</Text>
            </Tap>
          ))}
      </View>
      {address !== undefined && (
        <>
          <TextInput
            style={s.field}
            value={address}
            placeholder="完整收货地址"
            maxLength={300}
            onChangeText={setAddress}
          />
          <View style={s.between}>
            <Tap onPress={() => setAddress(undefined)}>
              <Text style={s.note}>取消</Text>
            </Tap>
            <Tap
              disabled={locked || address.trim().length < 8}
              onPress={() => ask('PROPOSE_ADDRESS', address.trim())}
            >
              <Text style={s.link}>生成改址方案</Text>
            </Tap>
          </View>
        </>
      )}
    </View>
  );
}
