import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frames, applyEvent } from '../src/stream.ts';
import { group, originOf } from '../src/model.ts';
import { demoClient } from '../src/demo.ts';

test('AG-UI decodes arbitrary byte splits, heartbeats and CRLF without losing Chinese characters', () => {
  const events = [];
  const parse = frames((e) => events.push(e));
  const bytes = new TextEncoder().encode(
    ': keepalive\r\n\r\nevent: content\r\ndata: {"type":"TEXT_MESSAGE_CONTENT","messageId":"a","delta":"你好🌙"}\r\n\r\ndata: {"type":"RUN_FINISHED"}',
  );
  for (const byte of bytes) parse(Uint8Array.of(byte));
  parse();
  assert.equal(events.length, 2);
  assert.equal(events[0].delta, '你好🌙');
  assert.equal(events[1].type, 'RUN_FINISHED');
});
test('reconnect replaces partial answers without duplicating text or dropping attachments', () => {
  const initial = [{ id: 'a', role: 'user', content: '总结', resources: [{ fileName: '1.pdf' }] }];
  const snapshot = {
    type: 'MESSAGES_SNAPSHOT',
    messages: [
      { id: 'a', role: 'user', content: '总结' },
      { id: 'b', role: 'assistant', content: '第一' },
    ],
  };
  const next = applyEvent(applyEvent(initial, snapshot), {
    type: 'TEXT_MESSAGE_CONTENT',
    messageId: 'b',
    delta: '点',
  });
  assert.equal(next[1].content, '第一点');
  assert.equal(next[0].resources[0].fileName, '1.pdf');
  assert.deepEqual(applyEvent(next, snapshot), applyEvent(initial, snapshot));
});
test('only configured private LAN origins allow plain HTTP', () => {
  assert.equal(originOf('https://host.test/', false), 'https://host.test');
  assert.equal(originOf('http://192.168.0.42:8083', true), 'http://192.168.0.42:8083');
  assert.throws(() => originOf('http://192.168.0.42:8083', false));
  for (const value of [
    'http://host.test',
    'https://a:b@host.test',
    'https://host.test/api',
    'file:///tmp',
  ])
    assert.throws(() => originOf(value, true));
});
test('work requiring attention stays separate from successful jobs', () => {
  assert.equal(group('VERIFICATION_FAILED'), '待确认');
  assert.equal(group('GOOD'), '已完成');
  assert.equal(group('IN_PROGRESS'), '进行中');
  assert.equal(group('FAILED'), '其他');
});
test('demo input, stream, re-open and decision are isolated to one account', async () => {
  const client = demoClient();
  const signal = new AbortController().signal;
  const { sessionId } = await client.create('standard-chat');
  let items = [];
  await client.run(sessionId, 'r1', { text: '你好' }, signal, (e) => (items = applyEvent(items, e)));
  assert.deepEqual((await client.thread(sessionId)).messages.messages, items);
  const [request] = await client.approvals();
  await client.run(
    request.sessionId,
    'r2',
    { approvalId: request.approvalId, decision: 'DENY' },
    signal,
    () => {},
  );
  assert.equal((await client.approvals()).length, 0);
  assert.equal((await demoClient().approvals()).length, 1);
});
