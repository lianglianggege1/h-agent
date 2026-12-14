import { fetch } from 'expo/fetch';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { frames, type AgentEvent } from './stream';
import type { Account, Action, Approval, Session, Task, Thread } from './model';

export type Slider = {
  id: string;
  backgroundImage: string;
  templateImage: string;
  backgroundImageWidth: number;
  backgroundImageHeight: number;
  templateImageWidth: number;
  templateImageHeight: number;
};
export type Track = { x: number; y: number; t: number; type: 'down' | 'move' | 'up' };
export function service(origin: string, token = '', expired = () => {}) {
  const auth: Record<string, string> = token ? { Authorization: 'Bearer ' + token } : {};
  async function request(path: string, body?: unknown, signal?: AbortSignal, sse = false) {
    const form = body instanceof FormData;
    const timeout = new AbortController();
    const timer = signal ? null : setTimeout(() => timeout.abort(), 20000);
    const response = await fetch(origin + '/api' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...auth,
        ...(form ? {} : { 'Content-Type': 'application/json' }),
        Accept: sse ? 'text/event-stream' : 'application/json',
      },
      body: form ? body : JSON.stringify(body),
      credentials: 'omit',
      signal: signal ?? timeout.signal,
    }).finally(() => {
      if (timer) clearTimeout(timer);
    });
    if (token && response.status === 401) expired();
    if (!response.ok) {
      const err = await response.json().catch(() => null);
      throw Error(err?.message || err?.msg || '服务请求失败（' + response.status + '）');
    }
    return response;
  }
  async function json<T>(path: string, body?: unknown): Promise<T> {
    const result = await (await request(path, body)).json();
    if (result.code !== 0 && result.code !== 200)
      throw Error(result.message || result.msg || '请求未完成');
    return result.data;
  }
  return {
    challenge: (email: string) => json<Slider>('/captcha/challenges', { email, purpose: 'LOGIN' }),
    async login(
      email: string,
      password: string,
      c: Slider,
      trackList: Track[],
      startTime: number,
    ): Promise<Account> {
      const { captchaProof } = await json<{ captchaProof: string }>('/captcha/verifications', {
        id: c.id,
        purpose: 'LOGIN',
        email,
        data: {
          bgImageWidth: c.backgroundImageWidth,
          bgImageHeight: c.backgroundImageHeight,
          templateImageWidth: c.templateImageWidth,
          templateImageHeight: c.templateImageHeight,
          startTime,
          stopTime: Date.now(),
          trackList,
        },
      });
      const { accessToken } = await json<{ accessToken: string }>('/auth/login', {
        email,
        password,
        captchaProof,
      });
      if (!accessToken) throw Error('登录未返回凭据');
      return { origin, email, token: accessToken };
    },
    logout: () => json('/auth/logout', {}),
    history: (page = 0) => json<Session[]>('/chat/sessions/history?size=30&page=' + page),
    tasks: () => json<Task[]>('/workspace/tasks'),
    approvals: () => json<Approval[]>('/chat/approvals/pending'),
    create: async (agentId: string) =>
      (
        await json<{ session: Session }>('/chat/sessions/create', {
          agentId,
          approvalMode: agentId === 'harness-agent' ? 'DEFAULT' : null,
        })
      ).session,
    thread: (id: string) => json<Thread>('/chat/agui/threads/' + encodeURIComponent(id)),
    stop: (id: string, runId: string) =>
      json('/chat/agui/threads/' + encodeURIComponent(id) + '/stop', { runId }),
    async run(
      threadId: string,
      runId: string,
      action: Action,
      signal: AbortSignal,
      emit: (e: AgentEvent) => void,
    ) {
      const resources = [];
      if ('file' in action && action.file) {
        const form = new FormData();
        form.append('file', new File(action.file.uri), action.file.name);
        form.append('role', 'ATTACHMENT');
        const uploaded = await (await request('/chat/resources/upload', form, signal)).json();
        resources.push({ resourceId: uploaded.resourceId, source: 'UPLOAD', role: 'ATTACHMENT' });
      }
      const response = await request(
        '/chat/agui',
        {
          threadId,
          runId,
          state: {},
          tools: [],
          context: [],
          messages: 'text' in action ? [{ id: randomUUID(), role: 'user', content: action.text }] : [],
          forwardedProps: 'text' in action ? { resources } : action,
        },
        signal,
        true,
      );
      if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
        const result = await response.json().catch(() => null);
        throw Error(result?.message || '服务没有返回消息流');
      }
      let finished = false;
      const parse = frames((event) => {
        if (event.type === 'RUN_ERROR') throw Error(event.message || '助手执行失败');
        if (event.type === 'RUN_FINISHED') finished = true;
        emit(event);
      });
      const reader = response.body.getReader();
      try {
        while (!finished) {
          const { done, value } = await reader.read();
          parse(done ? undefined : value);
          if (done) break;
        }
        if (!finished && !signal.aborted) throw Error('连接中断，请重新同步会话');
      } finally {
        await reader.cancel().catch(() => {});
      }
    },
  };
}
export type Client = ReturnType<typeof service>;
