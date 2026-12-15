import type { DocTask, Message, Activity, CardContent, Entry, Thread } from './model.ts';

export type AgentEvent = {
  type: string;
  messages?: Message[];
  messageId?: string;
  delta?: string;
  activityType?: string;
  content?: CardContent;
  patch?: Patch[];
  message?: string;
};
// SSE frames may span byte chunks, including in the middle of a Chinese character.
export function frames(emit: (event: AgentEvent) => void) {
  let pending = '';
  const decoder = new TextDecoder();
  return (bytes?: Uint8Array) => {
    pending += decoder.decode(bytes, { stream: bytes !== undefined });
    if (bytes === undefined) pending += '\n\n';
    const parts = pending.split(/\r?\n\r?\n/);
    pending = parts.pop()!;
    for (const frame of parts) {
      const data = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (data && data !== '[DONE]') emit(JSON.parse(data));
    }
  };
}
export function applyEvent(messages: Message[], event: AgentEvent) {
  if (event.type === 'MESSAGES_SNAPSHOT' && event.messages) {
    const resources = new Map(messages.map((m) => [m.id, m.resources]));
    return event.messages
      .filter((m) => ['user', 'assistant'].includes(m.role))
      .map((m) => (resources.get(m.id) ? { ...m, resources: resources.get(m.id) } : m));
  }
  if (event.type !== 'TEXT_MESSAGE_CONTENT' || !event.messageId || !event.delta) return messages;
  const id = event.messageId;
  if (!messages.some((m) => m.id === id))
    return [...messages, { id, role: 'assistant', content: event.delta }];
  return messages.map((m) => (m.id === id ? { ...m, content: m.content + event.delta } : m));
}

type Patch = { op: string; path: string; value: unknown };
export type Conversation = { messages: Message[]; cards: Record<string, Activity> };
export function fromThread(thread: Thread): Conversation {
  const runs = thread.runs ?? [];
  const messages = new Map(thread.messages.messages.map((m) => [m.id, m]));
  const cards: Conversation['cards'] = {};
  for (const run of runs) {
    for (const m of run.partialMessages ?? []) messages.set(m.id, { ...m, role: 'assistant' });
    for (const card of run.activities ?? []) cards[card.id] = card;
  }
  return { messages: [...messages.values()], cards };
}

// Only apply paths emitted by AguiRunProjection. A reconnect snapshot replaces all earlier chunks.
function patchProgress(content: CardContent, { op, path, value }: Patch): CardContent {
  if (op !== 'add' && op !== 'replace') return content;
  if (path === '/steps' && Array.isArray(value)) return { ...content, steps: value };
  if (path === '/answerStarted' && typeof value === 'boolean')
    return { ...content, answerStarted: value };
  if (path === '/processEndedAt' && typeof value === 'number')
    return { ...content, processEndedAt: value };
  const entries = content.entries ?? [];
  if (path === '/entries/-' && value && typeof value === 'object')
    return { ...content, entries: [...entries, value as Entry] };
  const match = /^\/entries\/(\d+|last)\/chunks\/-$/.exec(path);
  if (!match || typeof value !== 'string') return content;
  const index = match[1] === 'last' ? entries.length - 1 : Number(match[1]);
  if (entries[index]?.type !== 'reasoning') return content;
  return {
    ...content,
    entries: entries.map((e, i) =>
      i === index ? { ...e, chunks: [(e.chunks ?? []).join('') + value] } : e,
    ),
  };
}

export function receive(state: Conversation, event: AgentEvent): Conversation {
  const { messageId: id, activityType, type } = event;
  if (!id || !activityType) {
    const messages = applyEvent(state.messages, event);
    return messages === state.messages ? state : { ...state, messages };
  }
  const previous = state.cards[id];
  const content =
    type === 'ACTIVITY_SNAPSHOT'
      ? event.content
      : type === 'ACTIVITY_DELTA' && activityType === 'h-agent.progress' && previous
        ? event.patch?.reduce(patchProgress, previous.content)
        : undefined;
  if (!content) return state;
  if (activityType === 'h-agent.resource' && content.message) {
    const m = content.message;
    const messages = state.messages.some((item) => item.id === m.id)
      ? state.messages.map((item) => (item.id === m.id ? m : item))
      : [...state.messages, m];
    return { ...state, messages };
  }
  return { ...state, cards: { ...state.cards, [id]: { id, activityType, content } } };
}

// Document jobs run independently of AG-UI. Do not render an extra card once its file arrives.
export function mergeDocuments(state: Conversation, tasks: DocTask[]): Conversation {
  const delivered = new Set(state.messages.flatMap((m) => m.resources?.map((r) => r.id) ?? []));
  const cards = Object.fromEntries(
    Object.entries(state.cards).filter(([, card]) => card.activityType !== 'h-agent.document'),
  );
  for (const task of tasks) {
    // Older OCR records may only identify the attachment. Never attach them to an unrelated turn.
    const anchorMessageId = task.anchorMessageId ?? (task.resourceId
      ? state.messages.find(m => m.role === 'user' && m.resources?.some(r => r.id === task.resourceId))?.id
      : undefined);
    if (
      !anchorMessageId ||
      task.status === 'SUPERSEDED' ||
      (task.kind === 'GENERATE' &&
        task.status === 'COMPLETED' &&
        task.outputResourceId &&
        delivered.has(task.outputResourceId))
    )
      continue;
    const id = 'document-' + task.taskId;
    cards[id] = {
      id,
      activityType: 'h-agent.document',
      content: { task, anchorMessageId, anchorPlacement: 'AFTER' },
    };
  }
  return { ...state, cards };
}

// Several AG-UI runs may belong to one answer. A pause or approval continues it,
// while an edit (same user message ID) starts a fresh process.
function turnActivities(cards: Activity[], turns: Map<string, string>) {
  const groups = new Map<string, Activity[]>();
  const owner = (card: Activity) => {
    const key = card.content.turnAnchorMessageId ?? card.content.anchorMessageId;
    return key ? turns.get(key) || key : card.id;
  };
  for (const card of cards) {
    if (card.activityType !== 'h-agent.progress') continue;
    const key = owner(card);
    const group = groups.get(key) ?? [];
    group.push(card);
    groups.set(key, group);
  }
  const hidden = new Set<string>();
  const merged = new Map<string, Activity>();
  for (const group of groups.values()) {
    if (group.length === 1) continue;
    group.sort((a, b) => (a.content.startedAt ?? 0) - (b.content.startedAt ?? 0));
    let start = 0;
    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1].content;
      const resume =
        ['PAUSED', 'RESUMED', 'WAITING_APPROVAL'].includes(prev.status ?? '') ||
        (prev.status === 'FAILED' && prev.continuable);
      if (!resume || group[i].content.replacesPrevious) start = i;
    }
    const chain = group.slice(start);
    const first = chain[0],
      last = chain[chain.length - 1];
    for (const item of group) if (item !== first) hidden.add(item.id);
    const entries: Entry[] = [];
    const steps = new Map<string, NonNullable<CardContent['steps']>[number]>();
    let elapsedBeforeMs = 0;
    for (const item of chain) {
      const data = item.content;
      for (const step of data.steps ?? []) steps.set(step.id, step);
      if (data.entries?.length)
        entries.push(...data.entries.map((e) => ({ ...e, id: item.id + '/' + e.id })));
      else {
        if (data.reasoning)
          entries.push({ type: 'reasoning', id: item.id + '/reasoning', chunks: [data.reasoning] });
        for (const step of data.steps ?? [])
          entries.push({ type: 'step', id: item.id + '/' + step.id, stepId: step.id });
      }
      elapsedBeforeMs += data.elapsedBeforeMs ?? 0;
      if (item !== last && data.processEndedAt && data.startedAt)
        elapsedBeforeMs += Math.max(0, data.processEndedAt - data.startedAt);
    }
    merged.set(first.id, {
      ...first,
      content: {
        ...last.content,
        anchorMessageId: first.content.anchorMessageId,
        anchorPlacement: first.content.anchorPlacement,
        entries,
        steps: [...steps.values()],
        elapsedBeforeMs,
        reasoning: '',
        replacesPrevious: start > 0 || first.content.replacesPrevious,
        answerStarted: chain.some((item) => item.content.answerStarted),
      },
    });
  }
  return cards.filter((c) => !hidden.has(c.id)).map((c) => merged.get(c.id) ?? c);
}

export function timeline({ messages, cards }: Conversation) {
  const items: (Message | Activity)[] = [];
  const grouped = new Map<string, Activity[]>();
  const ids = new Set(messages.map((m) => m.id));
  const withReasoning = new Set<string>();
  let turn = '';
  const turns = new Map<string, string>();
  for (const m of messages) {
    if (m.role === 'user') turn = m.id;
    turns.set(m.id, turn);
  }
  const visible = turnActivities(Object.values(cards), turns);
  for (const card of visible) {
    const {
      anchorMessageId: anchor,
      anchorPlacement,
      entries,
      reasoning,
      replacesPrevious,
    } = card.content;
    if (anchor && !ids.has(anchor) && card.content.status !== 'RUNNING') continue;
    if (
      card.activityType === 'h-agent.progress' &&
      anchor &&
      (replacesPrevious || reasoning || entries?.some((e) => e.type === 'reasoning'))
    )
      withReasoning.add(turns.get(anchor) ?? anchor);
    const key = anchor && ids.has(anchor) ? (anchorPlacement ?? 'AFTER') + anchor : 'tail';
    grouped.set(key, [...(grouped.get(key) ?? []), card]);
  }
  for (const [key, list] of grouped) {
    grouped.set(
      key,
      list.filter((card) => {
        const anchor = card.content.turnAnchorMessageId ?? card.content.anchorMessageId;
        return (
          card.activityType !== 'h-agent.reasoning' ||
          !anchor ||
          !withReasoning.has(turns.get(anchor) ?? anchor)
        );
      }),
    );
  }
  for (const m of messages) {
    items.push(...(grouped.get('BEFORE' + m.id) ?? []));
    if (m.messageType === 'REASONING' || m.role === 'system') {
      const reasoning = m.messageType === 'REASONING';
      if (!reasoning || !withReasoning.has(turns.get(m.id)!))
        items.push({
          id: m.id,
          activityType: reasoning ? 'h-agent.reasoning' : 'h-agent.assignment',
          content: { text: m.content },
        });
    } else items.push(m);
    items.push(...(grouped.get('AFTER' + m.id) ?? []));
  }
  return items.concat(grouped.get('tail') ?? []);
}

// Expo may deliver an entire SSE burst at once. Pace only live text, never replay history.
function* split(event: AgentEvent): Generator<AgentEvent> {
  if (event.type === 'TEXT_MESSAGE_CONTENT' && event.delta) {
    for (const part of event.delta.match(/[\s\S]/gu) ?? []) yield { ...event, delta: part };
    return;
  }
  if (event.type === 'ACTIVITY_DELTA' && event.patch) {
    for (const patch of event.patch) {
      const { path, value } = patch;
      const entry = path === '/entries/-' ? (value as Entry) : undefined;
      const text =
        entry?.type === 'reasoning'
          ? entry.chunks?.join('')
          : path.endsWith('/chunks/-') && typeof value === 'string'
            ? value
            : undefined;
      if (!text) {
        yield { ...event, patch: [patch] };
        continue;
      }
      let first = true;
      for (const part of text.match(/[\s\S]/gu) ?? []) {
        yield {
          ...event,
          patch: [
            entry
              ? first
                ? { ...patch, value: { ...entry, chunks: [part] } }
                : { ...patch, path: '/entries/last/chunks/-', value: part }
              : { ...patch, value: part },
          ],
        };
        first = false;
      }
    }
    return;
  }
  yield event;
}

export function playback(signal: AbortSignal, apply: (batch: AgentEvent[]) => void) {
  const queue: AgentEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resolve: () => void;
  const done = new Promise<void>((finish) => (resolve = finish));
  let ended = false;
  function cancel() {
    clearTimeout(timer);
    queue.length = 0;
    signal.removeEventListener('abort', cancel);
    resolve();
  }
  function tick() {
    timer = undefined;
    if (signal.aborted) return cancel();
    if (!queue.length) {
      if (ended) cancel();
      return;
    }
    {
      // Drain bookkeeping in one frame, but never let a final snapshot hide a text frame.
      const batch: AgentEvent[] = [];
      let count = 0;
      const limit = Math.max(1, Math.ceil(queue.length / 28));
      let textId: string | undefined;
      for (const event of queue) {
        const answer = event.type === 'TEXT_MESSAGE_CONTENT';
        const patch = event.patch?.[0];
        const reasoning =
          event.type === 'ACTIVITY_DELTA' &&
          (patch?.path.endsWith('/chunks/-') ||
            (patch?.path === '/entries/-' && (patch.value as Entry)?.type === 'reasoning'));
        if (textId && (!answer || event.messageId !== textId)) break;
        if (answer) {
          if (count && !textId) break;
          textId = event.messageId;
        }
        batch.push(event);
        if ((answer || reasoning) && ++count >= limit) break;
      }
      queue.splice(0, batch.length);
      apply(batch);
    }
    if (queue.length || !ended) timer = setTimeout(tick, queue.length > 20 ? 18 : 45);
    else if (ended) cancel();
  }
  signal.addEventListener('abort', cancel);
  return {
    push(event: AgentEvent) {
      if (signal.aborted || ended) return;
      for (const part of split(event)) queue.push(part);
      if (!timer) timer = setTimeout(tick, 0);
    },
    finish() {
      ended = true;
      if (!timer) cancel();
      return done;
    },
  };
}

// A synchronous assistant can commit its entire answer in a snapshot. Only pace the
// answer following the newly submitted user message, never history or a reconnect.
export function liveReply(
  text: string,
  emit: (event: AgentEvent) => void,
  existing?: ReadonlySet<string>,
) {
  let anchor: string | undefined;
  let answered = false;
  return (event: AgentEvent) => {
    if (event.type === 'TEXT_MESSAGE_CONTENT' && event.delta) answered = true;
    if (event.type === 'MESSAGES_SNAPSHOT' && event.messages && !answered) {
      const last = event.messages.at(-1);
      if (last?.role === 'user' && last.content?.trim() === text.trim()) anchor = last.id;
      const question = event.messages.at(-2);
      // A fast run may finish before the AG-UI observer attaches. Its first frame already
      // contains both messages. Only pace it when the pair is absent from local history.
      if (
        !anchor &&
        existing &&
        question?.role === 'user' &&
        question.content.trim() === text.trim() &&
        !existing.has(question.id) &&
        last?.role === 'assistant' &&
        !existing.has(last.id)
      ) {
        anchor = question.id;
        emit({ ...event, messages: event.messages.slice(0, -1) });
      }
      if (anchor && last?.role === 'assistant' && last.content && question?.id === anchor) {
        answered = true;
        emit({ type: 'TEXT_MESSAGE_CONTENT', messageId: last.id, delta: last.content });
      }
    }
    emit(event);
  };
}
