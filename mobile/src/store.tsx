import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { service } from './api';
import { demoClient } from './demo';
import { problem, type Account, type Inbox } from './model';

const key = 'hagent.account.v1';
const originKey = 'hagent.origin.v1';
const empty: Inbox = { sessions: [], approvals: [], tasks: [] };
function useAccount() {
  const [account, setAccount] = useState<Account | null>(null);
  const [lastOrigin, setLastOrigin] = useState('');
  const [ready, setReady] = useState(false);
  const [inbox, setInbox] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    Promise.all([SecureStore.getItemAsync(key), SecureStore.getItemAsync(originKey).catch(() => null)])
      .then(([raw, saved]) => {
        const restored: Account | null = raw ? JSON.parse(raw) : null;
        setAccount(restored);
        setLastOrigin(restored?.origin || saved || '');
        if (restored?.token && !saved)
          return SecureStore.setItemAsync(originKey, restored.origin);
      })
      .catch(() => setError('无法读取登录信息'))
      .finally(() => setReady(true));
  }, []);
  const rememberOrigin = useCallback(async (origin: string) => {
    await SecureStore.setItemAsync(originKey, origin);
    setLastOrigin(origin);
  }, []);
  const change = useCallback(async (next: Account | null) => {
    if (next?.token) {
      await rememberOrigin(next.origin);
      await SecureStore.setItemAsync(key, JSON.stringify(next));
    } else await SecureStore.deleteItemAsync(key);
    generation.current++;
    setInbox(empty);
    setError('');
    setBusy(false);
    setAccount(next);
  }, [rememberOrigin]);
  const demo = account?.origin === 'demo';
  const current = useRef(account);
  useEffect(() => {
    current.current = account;
  }, [account]);
  const [expired, setExpired] = useState<Account | null>(null);
  useEffect(() => {
    if (expired && expired === account) {
      const timer = setTimeout(
        () =>
          void change(null).then(() => {
            setExpired(null);
            setError('登录已过期，请重新登录');
          }),
        0,
      );
      return () => clearTimeout(timer);
    }
  }, [expired, account, change]);
  const client = useMemo(
    () =>
      !account
        ? null
        : demo
          ? demoClient()
          : service(account.origin, account.token, () => setExpired(account)),
    [account, demo],
  );
  const refresh = useCallback(async () => {
    if (!client || current.current !== account) return;
    const ticket = ++generation.current;
    setBusy(true);
    const [sessions, tasks, approvals] = await Promise.allSettled([
      client.history(),
      client.tasks(),
      client.approvals(),
    ]);
    if (ticket !== generation.current) return;
    setInbox((prev) => ({
      sessions: sessions.status === 'fulfilled' ? sessions.value : prev.sessions,
      tasks: tasks.status === 'fulfilled' ? tasks.value : prev.tasks,
      approvals: approvals.status === 'fulfilled' ? approvals.value : prev.approvals,
    }));
    const fail = [sessions, tasks, approvals].find((r) => r.status === 'rejected');
    setError(fail?.status === 'rejected' ? '部分内容未同步 · ' + problem(fail.reason) : '');
    setBusy(false);
  }, [client, account]);
  useEffect(() => {
    if (!client) return;
    void refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 45000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [refresh, client]);
  return { ready, account, lastOrigin, rememberOrigin, change, client, demo, ...inbox, error, busy, refresh };
}
const Context = createContext<ReturnType<typeof useAccount> | null>(null);
export function Provider({ children }: { children: ReactNode }) {
  return <Context.Provider value={useAccount()}>{children}</Context.Provider>;
}
export const useStore = () => useContext(Context)!;
