import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomUUID } from 'node:crypto';

// Keep the real app adapters and wire formats, substituting only native I/O in Node.
const mocks = {
  'expo/fetch': 'export const fetch=(...args)=>globalThis.testFetch(...args)',
  'expo-file-system': 'export class File {}',
  'expo-crypto': "export {randomUUID} from 'node:crypto'",
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(mocks, specifier))
      return { url: 'data:text/javascript,' + encodeURIComponent(mocks[specifier]), shortCircuit: true };
    if (['./stream', './team'].includes(specifier)) return nextResolve(specifier + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { service } = await import('../src/api.ts');
const { matrix } = await import('../src/matrix.ts');
const client = service('https://backend.test', 'application-token');
test('助手 ID 原样传给服务端，个人提示词和独立审批模式不串用', async () => {
  const calls = [];
  globalThis.testFetch = async (url, init) => {
    assert.equal(url, 'https://backend.test/api/chat/sessions/create');
    const body = JSON.parse(init.body);
    calls.push(body);
    return Response.json({ code: 0, data: { session: { sessionId: 'new', agentId: body.agentId } } });
  };
  for (const agentId of [
    'standard-chat',
    'order-processing-assistant',
    'a2a-remote-story',
    'future-agent',
  ]) {
    const result = await client.create(agentId, agentId === 'standard-chat' ? 81 : undefined);
    assert.equal(result.agentId, agentId);
  }
  await client.create('harness-agent', undefined, 'EXPLORE');
  assert.deepEqual(
    calls.map((body) => body.approvalMode),
    [null, 'DEFAULT', null, null, 'EXPLORE'],
  );
  assert.deepEqual(
    calls.map((body) => body.promptId),
    [81, null, null, null, null],
  );
});
test('发送、继续、编辑、审批和断线观察均使用同一线程，观察不重发', async () => {
  const requests = [];
  const events = [];
  globalThis.testFetch = async (url, init) => {
    assert.equal(url, 'https://backend.test/api/chat/agui');
    assert.equal(init.headers.Authorization, 'Bearer application-token');
    const body = JSON.parse(init.body);
    assert.equal(body.threadId, 'child/1');
    requests.push(body);
    return new Response(
      'data: {"type":"ACTIVITY_SNAPSHOT","content":{"status":"RUNNING"}}\n\ndata: {"type":"RUN_FINISHED"}\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
  };
  const actions = [
    { text: '您好' },
    { operation: 'continue', sourceRunId: 'r' },
    { operation: 'edit', messageId: 'm', text: '新问题' },
    { approvalId: 'a', decision: 'DENY' },
    { observe: true },
  ];
  for (const action of actions)
    await client.run('child/1', randomUUID(), action, new AbortController().signal, (e) =>
      events.push(e.type),
    );
  assert.deepEqual(
    requests.map((r) => r.forwardedProps),
    [{ resources: [] }, ...actions.slice(1)],
  );
  assert.deepEqual(
    requests.map((r) => r.messages.length),
    [1, 0, 1, 0, 0],
  );
  assert.deepEqual(
    events,
    actions.flatMap(() => ['ACTIVITY_SNAPSHOT', 'RUN_FINISHED']),
  );
});
test('Matrix 的同步与发送使用独立认证，私聊目标只取所选房间', async () => {
  const paths = [];
  globalThis.testFetch = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer matrix-token');
    assert.equal(init.credentials, 'omit');
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://matrix.test');
    paths.push([init.method, parsed.pathname, parsed.searchParams.get('since')]);
    return Response.json({ next_batch: 'ok' });
  };
  const conn = matrix(
    { homeserverUrl: 'https://matrix.test', accessToken: 'matrix-token' },
    'https://backend.test',
  );
  await conn.sync('next batch', new AbortController().signal);
  await conn.send('!private:local', { body: '测试' }, 'test-id');
  assert.deepEqual(paths, [
    ['GET', '/_matrix/client/v3/sync', 'next batch'],
    ['PUT', '/_matrix/client/v3/rooms/!private%3Alocal/send/m.room.message/test-id', null],
  ]);
});
