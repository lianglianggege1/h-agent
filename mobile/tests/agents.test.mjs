import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromThread, playback, receive, timeline } from '../src/stream.ts';
import {
  directRoom,
  mergeSync,
  mediaUrl,
  matrixOrigin,
  textContent,
  progressType,
} from '../src/team.ts';
import { demoClient } from '../src/demo.ts';

const user = { id: 'u', role: 'user', content: '分析' };
const snapshot = {
  type: 'ACTIVITY_SNAPSHOT',
  messageId: 'progress-1',
  activityType: 'h-agent.progress',
  content: { runId: '1', anchorMessageId: 'u', entries: [], steps: [], status: 'RUNNING' },
};
const patch = (...patch) => ({ ...snapshot, type: 'ACTIVITY_DELTA', patch });
const entry = { id: 'e', type: 'reasoning', chunks: ['正在整理'] };
const step = { id: 's', type: 'step', stepId: 'tool-1' };
const add = (path, value) => ({ op: 'add', path, value });
const initial = { messages: [user], cards: {} };

test('进度增量、工具步骤、回答与重连快照保持顺序，未知补丁无效', () => {
  const start = receive(initial, snapshot);
  const first = receive(start, patch(add('/entries/-', entry)));
  const state = receive(
    first,
    patch(
      add('/entries/0/chunks/-', '资料'),
      add('/entries/-', step),
      { op: 'replace', path: '/steps', value: [{ id: 'tool-1', name: '搜索', status: 'completed' }] },
      add('/answerStarted', true),
      add('/processEndedAt', 900),
      add('/__proto__/bad', true),
    ),
  );
  const current = state.cards['progress-1'].content;
  assert.equal(current.entries[0].chunks.join(''), '正在整理资料');
  assert.equal(first.cards['progress-1'].content.entries[0].chunks.join(''), '正在整理');
  assert.equal(current.entries[1].stepId, current.steps[0].id);
  assert.equal(current.answerStarted, true);
  assert.equal(current.processEndedAt, 900);
  assert.equal({}.bad, undefined);
  assert.deepEqual(receive(state, snapshot), start);
  const result = receive(state, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: '回答' });
  assert.deepEqual(
    timeline(result).map((item) => item.id),
    ['u', 'progress-1', 'a'],
  );
});
test('历史只去重同一轮的思考，保留旧版消息、子助手委托和暂停的部分回答', () => {
  const state = fromThread({
    messages: {
      messages: [
        { role: 'system', id: 'assignment', content: '核对' },
        user,
        { role: 'assistant', messageType: 'REASONING', id: 'duplicate', content: '重复' },
        { role: 'assistant', id: 'a', content: '回答' },
        { ...user, id: 'v' },
        { role: 'assistant', messageType: 'REASONING', id: 'old', content: '旧版' },
      ],
    },
    runs: [
      {
        activities: [
          {
            id: 'p',
            activityType: snapshot.activityType,
            content: { ...snapshot.content, entries: [entry] },
          },
        ],
        partialMessages: [{ id: 'b', content: '部分回答' }],
      },
    ],
  });
  const items = timeline(state);
  assert.deepEqual(
    items.map((item) => item.id),
    ['assignment', 'u', 'p', 'a', 'v', 'old', 'b'],
  );
  assert.equal(items[0].activityType, 'h-agent.assignment');
  assert.equal(items.at(-1).role, 'assistant');
});
test('同一批网络数据也分帧显示思考和答案，完整保留中文及 emoji', async () => {
  const trace = [];
  let state = initial;
  const player = playback(new AbortController().signal, (batch) => {
    state = batch.reduce(receive, state);
    trace.push([
      state.cards['progress-1']?.content.entries[0]?.chunks.join(''),
      state.messages[1]?.content,
    ]);
  });
  const long = '演示逻辑🌙正在整理资料，检索已完成。';
  player.push(snapshot);
  player.push(patch(add('/entries/-', { ...entry, chunks: [long] }), add('/entries/0/chunks/-', '✓')));
  player.push({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: long });
  await player.finish();
  assert.ok(trace.some(([text, answer]) => text && text !== long && !answer));
  assert.ok(trace.some(([, answer]) => answer && answer !== long));
  assert.deepEqual(trace.at(-1), [long + '✓', long]);
});
test('切换会话取消排队的输出', async () => {
  const controller = new AbortController();
  const player = playback(controller.signal, () => assert.fail('不应播放旧会话'));
  player.push(snapshot);
  controller.abort();
  await player.finish();
});
test('从体验目录选择助手后可重开同一助手的会话和过程', async () => {
  const client = demoClient();
  for (const a of await client.agents()) {
    const session = await client.create(a.agentId);
    assert.equal(session.agentId, a.agentId);
    assert.equal(session.agentDisplayName, a.displayName);
  }
  const [session] = await client.history();
  await client.run(session.sessionId, 'r1', { text: '测试' }, new AbortController().signal, () => {});
  assert.equal(
    timeline(fromThread(await client.thread(session.sessionId)))[1].activityType,
    'h-agent.progress',
  );
});

const team = {
  userId: '@me:local',
  roomId: '!team',
  managerUserId: '@manager:local',
  workerUserId: '@worker:local',
  springWorkerUserId: '@spring:local',
};
const event = {
  event_id: 'e1',
  type: 'm.room.message',
  sender: team.managerUserId,
  origin_server_ts: 10,
  content: { body: '你好' },
};
const member = (state_key) => ({ type: 'm.room.member', state_key, content: { membership: 'join' } });
const joined = (...ids) => ({ state: { events: ids.map(member) }, timeline: { events: [event] } });
test('团队和私聊按房间隔离，重复同步不重复消息，进度按发件人与执行合并', () => {
  const { roomId, userId, managerUserId, workerUserId } = team;
  const first = mergeSync(
    { rooms: {}, direct: {} },
    {
      rooms: {
        join: {
          [roomId]: joined(userId, managerUserId),
          dm: joined(userId, managerUserId),
          group: joined(userId, managerUserId, workerUserId),
        },
      },
    },
  );
  assert.equal(directRoom(first, team, managerUserId), 'dm');
  assert.equal(directRoom(first, team, workerUserId), undefined);
  const progress = {
    ...event,
    event_id: 'a',
    type: progressType,
    content: { runId: 'r', status: 'RUNNING' },
  };
  const batch = {
    rooms: {
      join: {
        dm: {
          timeline: {
            events: [
              event,
              progress,
              { ...progress, event_id: 'b', content: { runId: 'r', status: 'COMPLETED' } },
              { ...progress, sender: workerUserId, event_id: 'c' },
            ],
          },
        },
      },
    },
  };
  const second = mergeSync(first, batch);
  assert.equal(second.rooms.dm.events.length, 3);
  assert.equal(second.rooms.dm.events[1].content.status, 'COMPLETED');
  assert.equal(second.rooms[roomId].events.length, 1);
  assert.equal(
    directRoom(mergeSync(second, { rooms: { leave: { dm: {} } } }), team, managerUserId),
    undefined,
  );
});
test('群聊 @ 与引用符合 Matrix 的格式，私聊不附带群聊提醒', () => {
  const body = '@Manager @SpringWorker @Worker2 你好';
  const data = textContent(body, team, false, event);
  assert.deepEqual(data['m.mentions'].user_ids, [team.managerUserId, team.springWorkerUserId]);
  assert.equal(data['m.relates_to']['m.in_reply_to'].event_id, 'e1');
  assert.equal(data.body, '> <@manager:local> 你好\n\n' + body);
  assert.ok(!textContent(body, team, true)['m.mentions']);
});
test('模拟器解析本机 Matrix 地址，媒体凭据只能指向配置的服务', () => {
  assert.equal(
    matrixOrigin('http://localhost:8008', 'http://10.0.2.2:8083', true),
    'http://10.0.2.2:8008',
  );
  assert.throws(() => matrixOrigin('http://localhost:8008', 'https://server.test', false));
  assert.equal(mediaUrl('https://one', 'https://other/hello'), undefined);
  assert.equal(mediaUrl('https://one', 'mxc://../id'), undefined);
  assert.equal(
    mediaUrl('https://one', 'mxc://two/file-id'),
    'https://one/_matrix/client/v1/media/download/two/file-id',
  );
});

test('四个字符的短回复与最终快照同时到达时，先逐字显示再替换临时消息', async () => {
  const trace = [];
  let state = initial;
  const player = playback(new AbortController().signal, (batch) => {
    state = batch.reduce(receive, state);
    const last = state.messages.at(-1);
    trace.push([last.id, last.content]);
  });
  player.push({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'temp', delta: '你好 👋' });
  player.push({
    type: 'MESSAGES_SNAPSHOT',
    messages: [user, { id: 'final', role: 'assistant', content: '你好 👋' }],
  });
  await player.finish();
  assert.deepEqual(
    trace.map((t) => t[1]),
    ['你', '你好', '你好 ', '你好 👋', '你好 👋'],
  );
  assert.equal(trace.at(-1)[0], 'final');
  assert.equal(state.messages.length, 2);
});

test('只有最终快照的回答也按增量显示，历史和已经流式返回的内容不重播', async () => {
  const { liveReply } = await import('../src/stream.ts');
  const events = [];
  const push = liveReply(user.content, (e) => events.push(e));
  const answer = { id: 'answer', role: 'assistant', content: '完成了' };
  const done = { type: 'MESSAGES_SNAPSHOT', messages: [user, answer] };
  push(done);
  assert.deepEqual(events, [done]);
  push({ type: 'MESSAGES_SNAPSHOT', messages: [user] });
  push(done);
  push(done);
  assert.equal(events.filter((e) => e.type === 'TEXT_MESSAGE_CONTENT').length, 1);
  assert.deepEqual(events.reduce(receive, initial).messages, [user, answer]);
});

test('首次订阅时本轮已结束，也先显示提问再逐帧输出，历史同文问题不回放', async () => {
  const { liveReply } = await import('../src/stream.ts');
  const reply = { id: 'new-reply', role: 'assistant', content: '你好，世界' };
  const snapshot = { type: 'MESSAGES_SNAPSHOT', messages: [user, reply] };
  const history = [];
  liveReply(user.content, (event) => history.push(event), new Set([user.id, reply.id]))(snapshot);
  assert.deepEqual(history, [snapshot]);
  let state = { messages: [], cards: {} };
  const seen = [];
  const player = playback(new AbortController().signal, (batch) => {
    state = batch.reduce(receive, state);
    seen.push(state.messages.at(-1)?.content);
  });
  liveReply(user.content, player.push, new Set())(snapshot);
  await player.finish();
  assert.ok(seen.includes('你'));
  assert.deepEqual(state.messages, [user, reply]);
});
test('文档任务锚定对应提问，过滤过期任务和已交付文件，保留其他卡片', async () => {
  const { mergeDocuments } = await import('../src/stream.ts');
  const state = {
    messages: [user, { id: 'a', role: 'assistant', content: '完成', resources: [{ id: 'doc' }] }],
    cards: { other: { id: 'other', activityType: 'h-agent.chart', content: {} } },
  };
  const tasks = ['WAITING_CONFIRMATION', 'SUPERSEDED', 'COMPLETED'].map((status, i) => ({
    taskId: String(i),
    anchorMessageId: user.id,
    status,
    kind: i === 2 ? 'GENERATE' : 'PARSE',
    outputResourceId: 'doc',
  }));
  const merged = mergeDocuments(state, tasks);
  assert.deepEqual(Object.keys(merged.cards), ['other', 'document-0']);
  assert.equal(timeline(merged)[1].id, 'document-0');
  assert.deepEqual(mergeDocuments(merged, []), state);
});
test('审批恢复、暂停续写合入同轮过程，编辑重答清除旧过程', () => {
  const part = (id, status, startedAt, text) => ({
    id,
    activityType: 'h-agent.progress',
    content: {
      anchorMessageId: 'u',
      status,
      startedAt,
      processEndedAt: startedAt + 25,
      entries: [{ ...entry, chunks: [text] }],
    },
  });
  const cards = {
    c: part('c', 'COMPLETED', 300, '完成'),
    a: part('a', 'WAITING_APPROVAL', 100, '准备'),
    b: part('b', 'PAUSED', 200, '查询'),
  };
  const state = { messages: [user], cards };
  const items = timeline(state);
  assert.equal(items.length, 2);
  assert.equal(items[1].content.elapsedBeforeMs, 50);
  assert.deepEqual(
    items[1].content.entries.flatMap((e) => e.chunks),
    ['准备', '查询', '完成'],
  );
  const edit = part('edit', 'RUNNING', 400, '重新整理');
  edit.content.replacesPrevious = true;
  assert.deepEqual(
    timeline({ ...state, cards: { ...cards, edit } }).map((x) => x.id),
    ['u', 'edit'],
  );
});
