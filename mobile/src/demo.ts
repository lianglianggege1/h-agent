import type { Activity, Approval, Message, Session, Task } from './model';
import type { Client } from './api';

export function demoClient(): Client {
  const date = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
  const sessions: Session[] = ['周末去杭州的两天', '整理本周的项目笔记', '每天早上读一份 AI 简报'].map(
    (title, i) => ({
      title,
      sessionId: String(i),
      agentId: i === 1 ? 'harness-agent' : 'standard-chat',
      agentDisplayName: i === 1 ? '协作助手' : '通用助手',
      updatedAt: date(16 + 54 * i),
    }),
  );
  const messages: Record<string, Message[]> = {};
  const activities: Record<string, Activity[]> = {};
  const replies = [
    '第一天从北山街出发，沿着西湖散步。第二天留给龙井村和九溪，下午坐高铁回家。\n\n想把第一天安排得更轻松吗？',
    '已按本周进展、待解决问题和下周计划整理好笔记。写入知识库前，需要你确认一次。',
    '本期精选了三篇关于移动端智能助手的文章，重点关注跨端同步、语音交互和设备端隐私。',
  ];
  sessions.forEach((s, i) => {
    messages[s.sessionId] = [
      { id: 'a', role: 'user', content: s.title },
      { id: 'b', role: 'assistant', content: replies[i] },
    ];
  });
  const approvals: Approval[] = [
    {
      sessionId: '1',
      approvalId: 'one',
      requestedAt: date(10),
      actions: [{ toolName: 'save_knowledge', summary: '将本周项目笔记写入个人知识库' }],
    },
  ];
  const tasks: Task[] = [
    {
      id: '1',
      kind: 'VIDEO',
      title: '杭州旅行短片',
      sessionId: '0',
      createdAt: date(4),
      status: 'IN_PROGRESS',
    },
    {
      id: '2',
      kind: 'DOCUMENT',
      title: '项目周报.pdf',
      sessionId: '1',
      createdAt: date(42),
      status: 'GOOD',
    },
    {
      id: '3',
      kind: 'AUTOMATION',
      title: 'AI 早间简报',
      sessionId: '2',
      createdAt: date(120),
      status: 'SUCCEEDED',
      output: replies[2],
    },
  ];
  const unavailable = async () => {
    throw Error('体验模式不支持登录操作');
  };
  return {
    activate: unavailable,
    deleteSession: unavailable,
    documents: unavailable,
    reocr: unavailable,
    review: unavailable,
    decideBlocks: unavailable,
    documentAction: unavailable,
    canvas: unavailable,
    saveCanvas: unavailable,
    changeCanvas: unavailable,
    exportCanvas: unavailable,
    topology: unavailable,
    savePrompt: unavailable,
    defaultPrompt: unavailable,
    deletePrompt: unavailable,
    knowledge: unavailable,
    manual: unavailable,
    uploadKnowledge: unavailable,
    deleteKnowledge: unavailable,
    segments: unavailable,
    editProposal: unavailable,
    tryProposal: unavailable,
    trial: unavailable,
    challenge: unavailable,
    login: unavailable,
    logout: async () => {},
    history: async (page) => (page ? [] : [...sessions]),
    tasks: async () => tasks,
    approvals: async () => [...approvals],
    agents: async () =>
      ['standard-chat', 'harness-agent', 'plan-execution-assistant'].map((agentId, i) => ({
        agentId,
        displayName: ['通用助手', '协作助手', '计划执行助手'][i],
        summary: ['提问和分析资料', '分配任务给协作者', '分步骤完成目标'][i],
        tags: [],
        domain: i === 2 ? '规划' : '通用',
        enabled: true,
        runtimeType: i === 1 ? 'HARNESS_STREAMING' : 'STANDARD_STREAMING_CHAT',
      })),
    message: unavailable,
    older: async () => ({ messages: [] }),
    proposals: async () => [],
    decideProposal: unavailable,
    prompts: async () => [],
    children: async () => [],
    team: unavailable,
    referenceOrder: unavailable,
    session: unavailable,
    orderCommand: unavailable,
    orderJob: unavailable,
    orders: async () => ({ orders: [], generation: '' }),
    pause: unavailable,
    create: async (agent) => {
      const session = {
        sessionId: String(sessions.length),
        title: '新对话',
        updatedAt: date(0),
        agentId: agent,
        agentDisplayName:
          agent === 'plan-execution-assistant'
            ? '计划执行助手'
            : agent === 'standard-chat'
              ? '通用助手'
              : '协作助手',
      };
      sessions.unshift(session);
      messages[session.sessionId] = [];
      return session;
    },
    thread: async (id) => ({
      messages: { messages: [...messages[id]] },
      activeRunId: null,
      executing: false,
      runs: [{ activities: activities[id] ?? [] }],
    }),
    stop: async () => {},
    async run(id, runId, action, signal, emit) {
      if ('observe' in action) return;
      const thread = messages[id];
      if ('text' in action) {
        if (!thread.length) sessions.find((s) => s.sessionId === id)!.title = action.text.slice(0, 22);
        thread.push({ id: runId + 'U', role: 'user', content: action.text });
      } else approvals.splice(0);
      emit({ type: 'MESSAGES_SNAPSHOT', messages: [...thread] });
      if ('text' in action) {
        const messageId = 'progress-' + runId;
        const activityType = 'h-agent.progress';
        const initial = {
          runId,
          status: 'RUNNING',
          entries: [],
          steps: [],
          anchorMessageId: runId + 'U',
          startedAt: Date.now(),
        };
        emit({ type: 'ACTIVITY_SNAPSHOT', messageId, activityType, content: initial });
        const entry = {
          id: 'demo',
          type: 'reasoning' as const,
          chunks: ['本地演示：正在整理问题，准备示例回复。'],
        };
        emit({
          type: 'ACTIVITY_DELTA',
          messageId,
          activityType,
          patch: [{ op: 'add', path: '/entries/-', value: entry }],
        });
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (signal.aborted) return;
        const content = {
          ...initial,
          entries: [entry],
          status: 'COMPLETED',
          answerStarted: true,
          processEndedAt: Date.now(),
        };
        (activities[id] ??= []).push({ id: messageId, activityType, content });
        emit({ type: 'ACTIVITY_SNAPSHOT', messageId, activityType, content });
      }
      const content =
        'decision' in action
          ? action.decision === 'APPROVE'
            ? '已模拟批准，没有写入真实数据。'
            : '已模拟拒绝，本次操作已取消。'
          : '这是本地体验回复。连接你的 H Agent 后，就能在这里继续电脑上的对话。';
      for (const delta of content.match(/.{1,3}/gu) ?? []) {
        await new Promise((resolve) => setTimeout(resolve, 55));
        if (signal.aborted) return;
        emit({ type: 'TEXT_MESSAGE_CONTENT', messageId: runId, delta });
      }
      thread.push({ id: runId, role: 'assistant', content });
    },
  };
}
