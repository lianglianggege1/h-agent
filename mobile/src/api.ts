import { fetch } from 'expo/fetch';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { frames, type AgentEvent } from './stream';
import type {
  AgentNode,
  Knowledge,
  Trial,
  LocalFile,
  Canvas,
  DocTask,
  Decision,
  Account,
  Action,
  Approval,
  Session,
  Task,
  Thread,
  Agent,
  Prompt,
  Child,
  TeamSession,
  Order,
  Proposal,
  OrderJob,
  Message,
} from './model';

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
const documents = (id: string) => '/chat/documents/sessions/' + encodeURIComponent(id);
const taskPath = (id: string, task: DocTask) =>
  documents(id) + '/tasks/' + encodeURIComponent(task.taskId);
export function service(origin: string, token = '', expired = () => {}) {
  const auth: Record<string, string> = token ? { Authorization: 'Bearer ' + token } : {};
  async function request(
    path: string,
    body?: unknown,
    signal?: AbortSignal,
    sse = false,
    method?: string,
  ) {
    const form = body instanceof FormData;
    const timeout = new AbortController();
    const timer = signal ? null : setTimeout(() => timeout.abort(), 20000);
    const response = await fetch(origin + '/api' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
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
  async function json<T>(path: string, body?: unknown, method?: string): Promise<T> {
    const result = await (await request(path, body, undefined, false, method)).json();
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
    activate: (targetSessionId: string, currentSessionId?: string) =>
      json<{ session: Session }>('/chat/sessions/activate', {
        targetSessionId,
        currentSessionId: currentSessionId ?? null,
      }),
    deleteSession: (id: string) =>
      json<void>('/chat/sessions/' + encodeURIComponent(id), undefined, 'DELETE'),
    documents: (id: string) => json<DocTask[]>(documents(id) + '/tasks'),
    reocr: (id: string, task: DocTask, block: string) =>
      json<string>(taskPath(id, task) + '/blocks/' + encodeURIComponent(block) + '/reocr', {
        revision: task.revision,
      }),
    review: (id: string, task: DocTask) => json<DocTask>(taskPath(id, task)),
    decideBlocks: (id: string, task: DocTask, blocks: Decision[]) =>
      json<DocTask>(taskPath(id, task) + '/decisions', { revision: task.revision, blocks }),
    documentAction: (id: string, task: DocTask, action: string) =>
      json<DocTask>(taskPath(id, task) + '/actions', {
        revision: task.revision,
        action,
        hint: '',
        allowUnchanged: action === 'REOCR',
      }),
    canvas: (id: string) => json<Canvas>(documents(id) + '/canvas'),
    saveCanvas: (id: string, revision: number, content: string) =>
      json<Canvas>(documents(id) + '/canvas', { revision, content }, 'PUT'),
    changeCanvas: (
      id: string,
      revision: number,
      action: 'import' | 'continue' | 'title',
      taskId = '',
      instruction = '',
    ) =>
      json<Canvas>(
        documents(id) + '/canvas/' + action,
        action === 'title' ? { revision } : { revision, taskId, instruction },
      ),
    exportCanvas: (id: string, revision: number) =>
      json(documents(id) + '/canvas/exports', { revision, format: 'docx' }),
    history: (page = 0) => json<Session[]>('/chat/sessions/history?size=30&page=' + page),
    tasks: () => json<Task[]>('/workspace/tasks'),
    approvals: () => json<Approval[]>('/chat/approvals/pending'),
    message: (thread: string, id: string) =>
      json<Message>(
        '/chat/sessions/' + encodeURIComponent(thread) + '/messages/' + encodeURIComponent(id),
      ),
    older: (id: string, before: number) =>
      json<Thread['messages']>(
        '/chat/sessions/' + encodeURIComponent(id) + '/messages?limit=50&beforeSeq=' + before,
      ),
    proposals: (id: string) =>
      json<Proposal[]>('/automations/proposals?sessionId=' + encodeURIComponent(id)),
    decideProposal: (id: string, confirm: boolean, revision?: string) =>
      json<Proposal>(
        '/automations/proposals/' + encodeURIComponent(id) + (confirm ? '/confirm' : '/discard'),
        confirm && revision ? { revision } : {},
      ),
    topology: (id: string) =>
      json<{ agent: Agent; root: AgentNode }>('/agents/' + encodeURIComponent(id) + '/topology'),
    savePrompt: (name: string, content: string, id?: number) =>
      json<Prompt>(
        '/chat/system-prompts' + (id ? '/' + id : ''),
        { name, content },
        id ? 'PUT' : 'POST',
      ),
    defaultPrompt: (id: number) => json<Prompt>('/chat/system-prompts/' + id + '/default', {}),
    deletePrompt: (id: number) => json('/chat/system-prompts/' + id, undefined, 'DELETE'),
    knowledge: () => json<Knowledge[]>('/knowledge/documents'),
    manual: (title: string, content: string) =>
      json<number>('/knowledge/documents/manual', { title, content }),
    uploadKnowledge: (file: LocalFile) => {
      const form = new FormData();
      form.append('file', new File(file.uri), file.name);
      return json<number>('/knowledge/documents/upload', form);
    },
    deleteKnowledge: (id: number) => json('/knowledge/documents/' + id, undefined, 'DELETE'),
    segments: (id: number, offset: number) =>
      json<{ text: string }[]>('/knowledge/documents/' + id + '/segments?limit=20&offset=' + offset),
    editProposal: (
      id: string,
      edit: {
        revision: string;
        instruction: string;
        cronExpression: string;
        zoneId: string;
        executionSessionId?: string;
      },
    ) => json<Proposal>('/automations/proposals/' + encodeURIComponent(id), edit, 'PUT'),
    tryProposal: (id: string, revision: string) =>
      json<Trial>('/automations/proposals/' + encodeURIComponent(id) + '/trials', { revision }),
    trial: (id: string) => json<Trial>('/automations/proposal-trials/' + encodeURIComponent(id)),
    agents: () => json<Agent[]>('/agents'),
    prompts: () => json<Prompt[]>('/chat/system-prompts'),
    children: (id: string) => json<Child[]>('/chat/sessions/' + encodeURIComponent(id) + '/subagents'),
    team: () => json<TeamSession>('/team/matrix-session'),
    referenceOrder: (id: string, order: string) =>
      json('/orders/threads/' + encodeURIComponent(id) + '/reference/' + encodeURIComponent(order), {}),
    session: (id: string) => json<Session>('/chat/sessions/' + encodeURIComponent(id)),
    orderCommand: (thread: string, order: Order, generation: string, action: string, detail: string) =>
      json<OrderJob>('/orders/threads/' + encodeURIComponent(thread) + '/commands', {
        commandId: randomUUID(),
        orderId: order.id,
        revision: order.revision,
        generation,
        action,
        detail,
      }),
    orderJob: (id: string) => json<OrderJob>('/orders/commands/' + encodeURIComponent(id)),
    orders: (id: string) =>
      json<{ orders: Order[]; generation: string }>('/orders?threadId=' + encodeURIComponent(id)),
    pause: (id: string, runId: string) =>
      json('/chat/agui/threads/' + encodeURIComponent(id) + '/pause', { runId }),
    create: async (
      agentId: string,
      promptId?: number,
      approvalMode?: string,
      currentSessionId?: string,
    ) =>
      (
        await json<{ session: Session }>('/chat/sessions/create', {
          currentSessionId,
          agentId,
          promptId: promptId ?? null,
          approvalMode:
            approvalMode ??
            (['harness-agent', 'order-processing-assistant'].includes(agentId) ? 'DEFAULT' : null),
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
      for (const file of 'files' in action ? (action.files ?? []) : []) {
        if ('resourceId' in file) {
          resources.push({
            resourceId: file.resourceId,
            source: 'HISTORY',
            role: /^(image|video|audio)\//.test(file.mimeType ?? '') ? 'REFERENCE' : 'ATTACHMENT',
          });
          continue;
        }
        const form = new FormData();
        form.append('file', new File(file.uri), file.name);
        form.append('role', 'ATTACHMENT');
        const uploaded = await (await request('/chat/resources/upload', form, signal)).json();
        if (!uploaded.resourceId) throw Error(uploaded.message || '附件上传失败');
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
          forwardedProps: 'text' in action && !('operation' in action) ? { resources } : action,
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
