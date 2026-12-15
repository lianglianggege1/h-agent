import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentMode, openDocument, recognitionPages } from '../src/document.ts';
import { mergeDocuments, timeline } from '../src/stream.ts';

const task = { taskId: 'scan', kind: 'PARSE', status: 'RECOGNIZED', released: true };
const draft = { sourceTaskId: task.taskId, revision: 3, content: '修改稿' };

test('进行中、过期、导出和未放行的任务不打开编辑器', async () => {
  for (const other of [
    { ...task, status: 'SUPERSEDED' },
    { ...task, kind: 'GENERATE' },
    { ...task, status: 'OCR_RUNNING', released: false },
    { ...task, status: 'FAILED', released: false },
  ]) {
    assert.equal(documentMode(other), undefined);
    assert.equal(await openDocument({}, 's', other, assert.fail), undefined);
  }
});

test('核对只查询所选任务的待确认块，状态变化时不会打开旧结果', async () => {
  for (const status of ['WAITING_CONFIRMATION', 'VERIFICATION_FAILED']) {
    const waiting = { ...task, status, released: false };
    const review = { ...waiting, pages: [{ number: 3, blocks: [{ id: 'b' }] }] };
    const client = {
      review: async (session, selected) => {
        assert.equal(session, 's');
        assert.equal(selected, waiting);
        return review;
      },
    };
    assert.deepEqual(await openDocument(client, 's', waiting, assert.fail), {
      mode: 'review',
      task: review,
    });
    await assert.rejects(
      openDocument({ review: async () => task }, 's', waiting, assert.fail),
      /已更新/,
    );
  }
});

test('首次编辑只导入所选识别结果，再次打开保留已保存的稿件', async () => {
  const calls = [];
  const client = {
    canvas: async () => ({ revision: 0, content: '' }),
    changeCanvas: async (...args) => {
      calls.push(args);
      return draft;
    },
  };
  const opened = await openDocument(client, 's', task, assert.fail);
  assert.deepEqual(opened, { mode: 'edit', task, canvas: draft });
  client.canvas = async () => draft;
  assert.deepEqual(await openDocument(client, 's', task, assert.fail), opened);
  assert.deepEqual(calls, [['s', 0, 'import', 'scan']]);
});

test('保留其他文稿不会触发导入，确认替换也必须核对版本和来源', async () => {
  const other = { ...draft, sourceTaskId: 'another' };
  const client = { canvas: async () => other, changeCanvas: assert.fail };
  assert.equal(await openDocument(client, 's', task, async () => false), undefined);
  client.changeCanvas = async (...args) => {
    assert.deepEqual(args, ['s', 3, 'import', 'scan']);
    throw Error('版本冲突');
  };
  await assert.rejects(
    openDocument(client, 's', task, async () => true),
    /版本冲突/,
  );
  client.changeCanvas = async () => other;
  await assert.rejects(
    openDocument(client, 's', task, async () => true),
    /来源已变化/,
  );
});

test('原文页码和服务端分页标记在跨页修改后保留', () => {
  const raw = '<!-- page 4 -->\n第一页\n\n<!-- page 5 -->\n第二页';
  const pages = recognitionPages(raw);
  assert.deepEqual(
    pages.map((p) => p.number),
    [4, 5],
  );
  assert.ok(pages.every((p) => !p.text.includes('<!--')));
  pages[1].text = '修改后的第二页';
  assert.equal(
    pages.map((p) => p.marker + p.text).join(''),
    raw.replace('第二页', '修改后的第二页'),
  );
  assert.deepEqual(recognitionPages('旧稿', 3), [{ marker: '', number: 3, text: '旧稿' }]);
});

test('缺少消息标识的历史识别只关联对应的用户附件', () => {
  const state = {
    messages: [
      { id: 'a', role: 'user', resources: [{ id: 'pdf' }] },
      { id: 'b', role: 'assistant' },
    ],
    cards: {},
  };
  const merged = mergeDocuments(state, [
    { ...task, resourceId: 'pdf' },
    { ...task, taskId: 'other', resourceId: 'missing' },
  ]);
  assert.deepEqual(
    timeline(merged).map((item) => item.id),
    ['a', 'document-scan', 'b'],
  );
});
