import { originOf, type TeamSession, type Chart, type Progress } from './model.ts';

export const progressType = 'com.h.agent.progress';
export const chartType = 'com.h.agent.chart';
export type TeamEvent = {
  receivedAt?: number;
  event_id: string;
  sender: string;
  origin_server_ts: number;
  type: string;
  state_key?: string;
  content: Partial<Progress> & {
    body?: string;
    msgtype?: string;
    info?: { mimetype?: string; size?: number; w?: number; h?: number };
    url?: string;
    chart?: Chart;
    chartId?: string;
    chartUrl?: string;
    title?: string;
    membership?: string;
    'm.relates_to'?: { 'm.in_reply_to'?: { event_id: string } };
  };
};
export type Sync = {
  next_batch: string;
  account_data?: { events: { type: string; content: Record<string, string[]> }[] };
  rooms?: {
    join?: Record<
      string,
      { timeline?: { events: TeamEvent[]; limited?: boolean }; state?: { events: TeamEvent[] } }
    >;
    leave?: Record<string, unknown>;
  };
};
export type Room = { members: string[]; events: TeamEvent[] };
export type Rooms = { rooms: Record<string, Room>; direct: Record<string, string[]> };

export function matrixOrigin(server: string, api: string, lan: boolean) {
  const url = new URL(server);
  if (['localhost', '127.0.0.1'].includes(url.hostname)) url.hostname = new URL(api).hostname;
  return originOf(url.href, lan);
}
export function members(team: TeamSession) {
  return [
    { label: 'Manager', id: team.managerUserId },
    { label: 'Worker', id: team.workerUserId },
    { label: 'SpringWorker', id: team.springWorkerUserId },
  ];
}
export function textContent(body: string, team: TeamSession, dm: boolean, reply?: TeamEvent) {
  const ids = dm
    ? []
    : members(team)
        .filter((m) => new RegExp('@' + m.label + '\\b', 'i').test(body))
        .map((m) => m.id);
  const quote = reply
    ? '> <' +
      reply.sender +
      '> ' +
      (reply.content.body || reply.content.title || '').split('\n')[0] +
      '\n\n'
    : '';
  return {
    msgtype: 'm.text',
    body: quote + body,
    ...(ids.length ? { 'm.mentions': { user_ids: ids } } : {}),
    ...(reply ? { 'm.relates_to': { 'm.in_reply_to': { event_id: reply.event_id } } } : {}),
  };
}

export function mergeSync(state: Rooms, batch: Sync, receivedAt?: number): Rooms {
  const rooms = { ...state.rooms };
  for (const id of Object.keys(batch.rooms?.leave ?? {})) delete rooms[id];
  for (const [id, update] of Object.entries(batch.rooms?.join ?? {})) {
    const room = rooms[id];
    const joined = new Set(room?.members);
    const events = new Map((room?.events ?? []).map((e) => [eventKey(e), e]));
    for (const event of [...(update.state?.events ?? []), ...(update.timeline?.events ?? [])]) {
      if (!event.content) continue;
      if (event.type === 'm.room.member' && event.state_key) {
        if (event.content.membership === 'join') joined.add(event.state_key);
        else joined.delete(event.state_key);
        continue;
      }
      if (!event.event_id || !event.sender || !event.content) continue;
      if (event.type === 'm.room.message' && typeof event.content.body !== 'string') continue;
      if (event.type === progressType && !validProgress(event.content)) continue;
      if (event.type === chartType && typeof event.content.title !== 'string') continue;
      if (!['m.room.message', progressType, chartType].includes(event.type)) continue;
      const key = eventKey(event);
      const previous = events.get(key);
      events.set(
        key,
        previous
          ? {
              ...event,
              origin_server_ts: previous.origin_server_ts,
              event_id: previous.event_id,
              receivedAt: previous.receivedAt,
            }
          : { ...event, receivedAt },
      );
    }
    rooms[id] = { members: [...joined], events: [...events.values()].slice(-300) };
  }
  return {
    rooms,
    direct: batch.account_data?.events.find((e) => e.type === 'm.direct')?.content ?? state.direct,
  };
}
function eventKey(e: TeamEvent) {
  return e.type === progressType ? e.sender + '/' + e.content.runId : e.event_id;
}

export function directRoom(state: Rooms, team: TeamSession, user: string) {
  const known = state.direct[user] ?? [];
  return [...new Set([...known, ...Object.keys(state.rooms)])].find((id) => {
    const room = state.rooms[id];
    return (
      id !== team.roomId &&
      room?.members.length === 2 &&
      room.members.includes(team.userId) &&
      room.members.includes(user)
    );
  });
}
export function mediaUrl(origin: string, mxc?: string) {
  const match = /^mxc:\/\/([a-zA-Z0-9.:-]+)\/([a-zA-Z0-9_-]+)$/.exec(mxc ?? '');
  if (!match || match[1] === '..' || match[1] === '.') return;
  return origin + '/_matrix/client/v1/media/download/' + encodeURIComponent(match[1]) + '/' + match[2];
}

function validProgress(data: TeamEvent['content']) {
  if (typeof data.runId !== 'string') return false;
  const { entries = [], steps = [] } = data;
  return (
    Array.isArray(entries) &&
    entries.every(
      (item) =>
        typeof item?.id === 'string' &&
        (item.type === 'step' ||
          (item.type === 'reasoning' &&
            Array.isArray(item.chunks) &&
            item.chunks.every((c) => typeof c === 'string'))),
    ) &&
    Array.isArray(steps) &&
    steps.every(
      (step) =>
        typeof step?.name === 'string' &&
        typeof step.status === 'string' &&
        (!step.result || typeof step.result === 'string'),
    ) &&
    (!data.reasoning || typeof data.reasoning === 'string')
  );
}

export function validChart(value: unknown): value is Chart {
  if (!value || typeof value !== 'object') return false;
  const chart = value as Chart;
  if (typeof chart.title !== 'string') return false;
  const table = chart.table;
  return (
    !table ||
    (Array.isArray(table.columns) &&
      Array.isArray(table.rows) &&
      table.rows.every((row) => Array.isArray(row)))
  );
}
