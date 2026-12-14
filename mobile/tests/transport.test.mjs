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

test('引用历史图片、音视频和文档时只转发资源 ID 与对应角色', async () => {
  const files = ['image/png', 'audio/mp4', 'video/mp4', 'application/pdf'].map((mimeType, i) => ({
    resourceId: String(i),
    mimeType,
    name: '附件',
  }));
  globalThis.testFetch = async (url, init) => {
    assert.equal(url, 'https://backend.test/api/chat/agui');
    assert.deepEqual(
      JSON.parse(init.body).forwardedProps.resources,
      files.map(({ resourceId }, i) => ({
        resourceId,
        source: 'HISTORY',
        role: i === 3 ? 'ATTACHMENT' : 'REFERENCE',
      })),
    );
    return new Response('data: {"type":"RUN_FINISHED"}\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  await client.run('t', randomUUID(), { text: '对比', files }, new AbortController().signal, () => {});
});
test('工作台会话、画布、文档审校、订单和提案沿用版本号与路径编码', async () => {
  const calls = [];
  globalThis.testFetch = async (url, init) => {
    calls.push([
      init.method,
      url.slice('https://backend.test/api'.length),
      init.body && JSON.parse(init.body),
    ]);
    return Response.json({ code: 0, data: null });
  };
  const root = '/chat/documents/sessions/a%2Fb';
  await client.activate('a/b', 'previous');
  await client.saveCanvas('a/b', 3, '原稿');
  await client.exportCanvas('a/b', 4);
  const blocks = [{ blockId: '7', action: 'CORRECT', text: '更正' }];
  await client.decideBlocks('a/b', { taskId: 'x/y', revision: 2 }, blocks);
  await client.referenceOrder('a/b', 'o/1');
  await client.tryProposal('x/y', 'v1');
  await client.deleteSession('a/b');
  assert.deepEqual(calls, [
    ['POST', '/chat/sessions/activate', { targetSessionId: 'a/b', currentSessionId: 'previous' }],
    ['PUT', root + '/canvas', { revision: 3, content: '原稿' }],
    ['POST', root + '/canvas/exports', { revision: 4, format: 'docx' }],
    ['POST', root + '/tasks/x%2Fy/decisions', { revision: 2, blocks }],
    ['POST', '/orders/threads/a%2Fb/reference/o%2F1', {}],
    ['POST', '/automations/proposals/x%2Fy/trials', { revision: 'v1' }],
    ['DELETE', '/chat/sessions/a%2Fb', undefined],
  ]);
});
