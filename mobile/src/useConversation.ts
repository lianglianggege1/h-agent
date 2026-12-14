import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useStore } from './store';
import { problem, type Action, type Message } from './model';
import { applyEvent } from './stream';

export function useConversation(initialId: string | undefined, team: boolean) {
  const { client, refresh, approvals } = useStore();
  const [id, setId] = useState(initialId);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(!!initialId);
  const [runId, setRunId] = useState('');
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const session = useRef(initialId);
  const approval = approvals.find((a) => a.sessionId === id);

  // A new observer can replace a stale stream. Reconnection never submits the user's prompt.
  const execute = useCallback(
    async (action?: Action) => {
      if (!client || (action && active.current)) return false;
      if (!action && !session.current) return false;
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      const { signal } = controller;
      setError('');
      setBusy(true);
      try {
        if (!session.current) {
          const created = await client.create(team ? 'harness-agent' : 'standard-chat');
          if (signal.aborted) return false;
          session.current = created.sessionId;
          setId(created.sessionId);
        }
        const threadId = session.current;
        let run = randomUUID() as string;
        const load = async () => {
          const state = await client.thread(threadId);
          if (!signal.aborted)
            setMessages(
              state.messages.messages.filter(
                (m) => m.messageType !== 'REASONING' && m.role !== 'system',
              ),
            );
          return state;
        };
        if (!action) {
          const state = await load();
          if (signal.aborted || (!state.executing && !state.activeRunId)) return true;
          run = state.activeRunId || run;
        } else if ('text' in action) {
          setMessages((current) => [...current, { id: run, role: 'user', content: action.text }]);
        }
        setRunId(run);
        await client.run(threadId, run, action ?? { observe: true }, signal, (event) => {
          if (!signal.aborted) setMessages((current) => applyEvent(current, event));
        });
        if (signal.aborted) return false;
        await load();
        return true;
      } catch (e) {
        if (!signal.aborted) setError(problem(e));
        return false;
      } finally {
        if (active.current === controller) {
          active.current = null;
          setBusy(false);
          setRunId('');
          void refresh();
        }
      }
    },
    [client, refresh, team],
  );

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
      clearTimeout(timer);
      listener.remove();
      active.current?.abort();
      active.current = null;
    };
  }, [execute, initialId]);

  async function stop() {
    if (!id || !runId || !client) return;
    try {
      await client.stop(id, runId);
      active.current?.abort();
      await execute();
    } catch (e) {
      setError(problem(e));
    }
  }
  return { id, messages, busy, runId, error, approval, execute, stop };
}
