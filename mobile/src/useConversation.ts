import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useStore } from './store';
import { pendingMedia, problem, type Action, type Child, type Message } from './model';
import { fromThread, mergeDocuments, liveReply, playback, receive, type Conversation } from './stream';

export function useConversation(
  initialId: string | undefined,
  agentId: string,
  harness: boolean,
  promptId?: number,
  approvalMode?: string,
  root?: string,
) {
  const { client, refresh, approvals, demo } = useStore();
  const [id, setId] = useState(initialId);
  const [conversation, setConversation] = useState<Conversation>({ messages: [], cards: {} });
  const knownMessages = useRef(new Set<string>());
  useEffect(() => {
    knownMessages.current = new Set(conversation.messages.map((m) => m.id));
  }, [conversation.messages]);
  const [older, setOlder] = useState<Message[]>([]);
  const [before, setBefore] = useState<number | null>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [paused, setPaused] = useState<string | null>(null);
  const [children, setChildren] = useState<Child[]>([]);
  const [busy, setBusy] = useState(!!initialId);
  const [runId, setRunId] = useState('');
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const session = useRef(initialId);
  const revision = useRef(0);
  const approval = approvals.find((a) => a.sessionId === id);

  // A new observer can replace a stale stream. Reconnection never submits the user's prompt.
  const execute = useCallback(
    async (action?: Action, prepare = false) => {
      if (!client || ((action || prepare) && active.current)) return false;
      if (!prepare && !action && !session.current) return false;
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      const { signal } = controller;
      setError('');
      setBusy(true);
      const history = knownMessages.current;
      let submitted = false;
      let optimisticId = '';
      revision.current++;
      try {
        if (!session.current) {
          const created = await client.create(agentId, promptId, approvalMode);
          if (signal.aborted) return false;
          session.current = created.sessionId;
          setId(created.sessionId);
        }
        if (prepare) return true;
        const threadId = session.current;
        let run = randomUUID() as string;
        const load = async () => {
          const state = await client.thread(threadId);
          if (!signal.aborted) {
            setConversation(fromThread(state));
            setPaused(state.pausedRunId ?? null);
            setBefore((current) =>
              current === undefined && state.messages.hasMore ? state.messages.nextBeforeSeq : current,
            );
            // Ancillary requests must not delay attaching to a running stream.
            const ticket = ++revision.current;
            if (harness || root)
              void client
                .children(root || threadId)
                .then((rows) => {
                  if (!signal.aborted && ticket === revision.current) setChildren(rows);
                })
                .catch(() => {}); // Snapshot cards still expose children if this endpoint is offline.
            void client
              .proposals(threadId)
              .then((rows) => {
                if (signal.aborted || ticket !== revision.current || !rows.length) return;
                setConversation((current) => {
                  const cards = { ...current.cards };
                  for (const proposal of rows) {
                    const id = 'automation-' + proposal.id;
                    cards[id] = {
                      id,
                      activityType: 'h-agent.automation',
                      content: {
                        proposal,
                        anchorMessageId: proposal.anchorMessageId,
                        anchorPlacement: proposal.anchorPlacement,
                      },
                    };
                  }
                  return { ...current, cards };
                });
              })
              .catch(() => {}); // Automation can be disabled on a personal server.
          }
          return state;
        };
        if (!action) {
          const state = await load();
          if (signal.aborted || (!state.executing && !state.activeRunId)) return true;
          run = state.activeRunId || run;
        } else if ('text' in action && !('operation' in action)) {
          optimisticId = run;
          setConversation((current) => ({
            ...current,
            messages: [...current.messages, { id: run, role: 'user', content: action.text }],
          }));
        }
        setRunId(run);
        const player = playback(signal, (batch) =>
          setConversation((current) => batch.reduce(receive, current)),
        );
        const emit =
          action && 'text' in action ? liveReply(action.text, player.push, history) : player.push;
        try {
          await client.run(threadId, run, action ?? { observe: true }, signal, (event) => {
            if (event.type === 'RUN_STARTED' || event.type === 'RUN_FINISHED') submitted = true;
            emit(event);
          });
        } finally {
          await player.finish();
        }
        if (signal.aborted) return submitted;
        await load();
        return true;
      } catch (e) {
        if (!signal.aborted) {
          setError(problem(e));
          if (optimisticId && !submitted)
            setConversation((current) => ({
              ...current,
              messages: current.messages.filter((m) => m.id !== optimisticId),
            }));
        }
        return submitted;
      } finally {
        if (active.current === controller) {
          active.current = null;
          setBusy(false);
          setRunId('');
          void refresh();
        }
      }
    },
    [client, refresh, agentId, promptId, approvalMode, harness, root],
  );

  const invalidate = useCallback(() => {
    revision.current++;
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (initialId) void execute();
    }, 0);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active' && session.current && (!active.current || active.current.signal.aborted))
        void execute();
      if (state === 'background' && session.current) active.current?.abort();
    });
    return () => {
      invalidate();
      clearTimeout(timer);
      listener.remove();
      active.current?.abort();
      active.current = null;
    };
  }, [execute, initialId, invalidate]);

  useEffect(() => {
    if (!client || !id || busy) return;
    const ids = conversation.messages.filter(pendingMedia).map((m) => m.id);
    if (!ids.length) return;
    let disposed = false;
    let polling = false;
    const timer = setInterval(async () => {
      if (polling || AppState.currentState !== 'active') return;
      polling = true;
      const results = await Promise.allSettled(ids.map((key) => client.message(id, key)));
      polling = false;
      if (disposed || active.current) return;
      const updates = new Map(
        results.flatMap((r) => (r.status === 'fulfilled' ? [[r.value.id, r.value] as const] : [])),
      );
      setConversation((current) => ({
        ...current,
        messages: current.messages.map((m) => updates.get(m.id) ?? m),
      }));
    }, 10000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [busy, client, id, conversation.messages]);

  const documentTools =
    !demo && ['standard-chat', 'harness-agent', 'plan-execution-assistant'].includes(agentId);
  useEffect(() => {
    if (!client || !id || busy || !documentTools) return;
    let disposed = false;
    let pending = false;
    let previous = '';
    const update = async () => {
      if (pending || AppState.currentState !== 'active') return;
      pending = true;
      const ticket = revision.current;
      try {
        const tasks = await client.documents(id);
        const signature = JSON.stringify(tasks);
        if (signature === previous || disposed || ticket !== revision.current || active.current) return;
        const snapshot = tasks.length ? await client.thread(id) : undefined;
        if (disposed || ticket !== revision.current || active.current) return;
        if (snapshot?.executing) {
          void execute();
          return;
        }
        previous = signature;
        setConversation((current) => {
          if (!snapshot) return mergeDocuments(current, tasks);
          const next = fromThread(snapshot);
          return mergeDocuments({ ...next, cards: { ...current.cards, ...next.cards } }, tasks);
        });
      } catch {
        /* Preserve the last good task list until the next poll. */
      } finally {
        pending = false;
      }
    };
    void update();
    const timer = setInterval(update, 5000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [client, id, busy, documentTools, execute]);

  function syncIfIdle() {
    if (!active.current) void execute();
  }

  async function stop(pause = false) {
    if (!id || !runId || !client) return;
    try {
      await (pause ? client.pause : client.stop)(id, runId);
      active.current?.abort();
      await execute();
    } catch (e) {
      setError(problem(e));
    }
  }
  async function more() {
    if (!client || !id || !before || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await client.older(id, before);
      setOlder((current) => [...page.messages, ...current]);
      setBefore(page.hasMore ? page.nextBeforeSeq : null);
    } catch (e) {
      setError(problem(e));
    } finally {
      setLoadingOlder(false);
    }
  }
  async function prepare() {
    return (await execute(undefined, true)) ? session.current : undefined;
  }
  const combined = older.length
    ? {
        ...conversation,
        messages: [...new Map([...older, ...conversation.messages].map((m) => [m.id, m])).values()],
      }
    : conversation;
  return {
    id,
    prepare,
    documentTools,
    syncIfIdle,
    more,
    before,
    loadingOlder,
    conversation: combined,
    paused,
    children,
    busy,
    runId,
    error,
    approval,
    execute,
    stop,
  };
}
