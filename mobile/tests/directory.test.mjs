import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionGroups, supportsCanvas } from '../src/model.ts';

const now = new Date(2026, 11, 15, 15);
function session(sessionId, day, agentId = 'standard-chat') {
  return {
    sessionId,
    title: sessionId,
    agentId,
    agentDisplayName: '通用助手',
    updatedAt: new Date(2026, 11, day, 12).toISOString(),
  };
}

test('directory merges pages using the latest first-page data and local day boundaries', () => {
  const updated = { ...session('a', 15), title: '更新后的标题' };
  const groups = sessionGroups(
    [updated, session('b', 9)],
    [session('a', 8), session('c', 8), session('d', 14)],
    '',
    false,
    now,
  );
  assert.deepEqual(
    groups.map((g) => [g.label, g.rows.map((row) => row.sessionId)]),
    [
      ['今天', ['a']],
      ['过去一周', ['d', 'b']],
      ['更早', ['c']],
    ],
  );
  assert.equal(groups[0].rows[0].title, updated.title);
});

test('canvas picker filters by the same capabilities as chat and searches older sessions', () => {
  const agent = session('普通会话', 15, 'car-rental-assistant');
  const doc = {
    ...session('项目计划', 8, 'plan-execution-assistant'),
    lastUserMessage: '整理 Word 文档',
  };
  assert.equal(supportsCanvas('harness-agent'), true);
  assert.equal(supportsCanvas('standard-chat'), true);
  assert.equal(supportsCanvas(agent.agentId), false);
  assert.deepEqual(sessionGroups([agent], [doc], ' word ', true, now)[0].rows, [doc]);
  assert.deepEqual(sessionGroups([agent], [], '', true, now), []);
  assert.equal(sessionGroups([agent], [], '通用助手', false, now)[0].rows[0], agent);
});
