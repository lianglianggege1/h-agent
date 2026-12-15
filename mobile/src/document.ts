import type { Client } from './api';
import type { Canvas, DocTask } from './model';

export type DocumentQuote = {
  fileName: string;
  page: number;
  revision: number;
  fragment: string;
};

export type EditorSelection =
  { mode: 'review'; task: DocTask } | { mode: 'edit'; task: DocTask; canvas: Canvas };

export function documentMode(task: DocTask) {
  if (!['PARSE', 'REVIEW'].includes(task.kind) || task.status === 'SUPERSEDED') return;
  if (task.released) return 'edit';
  if (['WAITING_CONFIRMATION', 'VERIFICATION_FAILED'].includes(task.status)) return 'review';
}

// The server keeps one versioned draft per conversation. Never bind another
// document's draft to the selected result, including after a concurrent edit.
export async function openDocument(
  client: Pick<Client, 'review' | 'canvas' | 'changeCanvas'>,
  sessionId: string,
  task: DocTask,
  confirmReplace: (draft: Canvas) => Promise<boolean>,
): Promise<EditorSelection | undefined> {
  const mode = documentMode(task);
  if (!mode) return;
  if (mode === 'review') {
    const review = await client.review(sessionId, task);
    if (review.taskId !== task.taskId || documentMode(review) !== 'review')
      throw Error('识别状态已更新，请返回对话查看最新结果');
    return { mode, task: review };
  }
  let canvas = await client.canvas(sessionId);
  if (canvas.sourceTaskId !== task.taskId) {
    if (canvas.content.trim() && !(await confirmReplace(canvas))) return;
    canvas = await client.changeCanvas(sessionId, canvas.revision, 'import', task.taskId);
  }
  if (canvas.sourceTaskId !== task.taskId) throw Error('编辑稿来源已变化，请重新打开识别结果');
  return { mode, task, canvas };
}

// Keep server page markers intact when saving, but out of the editable text.
export function recognitionPages(content: string, firstPage = 1) {
  const markers = [...content.matchAll(/^(?:\r?\n){0,2}<!-- page (\d+) -->[ \t]*(?:\r?\n|$)/gm)];
  if (!markers.length || markers[0].index !== 0)
    return [{ marker: '', number: firstPage, text: content }];
  return markers.map((m, i) => ({
    marker: m[0],
    number: Number(m[1]),
    text: content.slice(m.index + m[0].length, markers[i + 1]?.index),
  }));
}
