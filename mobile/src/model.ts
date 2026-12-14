export type Session = {
  sessionId: string;
  title: string;
  promptId?: number | null;
  agentId?: string;
  runtimeType?: string;
  agentDisplayName: string;
  updatedAt: string;
  lastUserMessage?: string;
};
export type Message = {
  id: string;
  role: string;
  content: string;
  messageType?: string;
  payload?: { status?: string } | null;
  resources?: {
    type?: string;
    fileName: string;
    downloadUrl?: string;
    viewUrl: string;
    mimeType: string;
  }[];
};
export type Approval = {
  approvalId: string;
  sessionId: string;
  requestedAt: string;
  actions: { toolName: string; summary: string }[];
};
export type Task = {
  kind: 'DOCUMENT' | 'VIDEO' | 'AUTOMATION';
  id: string;
  sessionId: string | null;
  title: string;
  status: string;
  createdAt: string;
  output?: string;
  failure?: string;
};
export type Inbox = { sessions: Session[]; tasks: Task[]; approvals: Approval[] };
export type Account = { origin: string; email: string; token: string };
export type Attachment = { uri: string; name: string };
export type Action =
  | { text: string; files?: Attachment[] }
  | { operation: 'continue'; sourceRunId: string }
  | { operation: 'edit'; messageId: string; text: string }
  | { decision: 'APPROVE' | 'DENY'; approvalId: string }
  | { observe: true };
export type Thread = {
  messages: { messages: Message[]; hasMore?: boolean; nextBeforeSeq?: number | null };
  activeRunId: string | null;
  executing: boolean;
  pausedRunId?: string | null;
  runs?: { activities?: Activity[]; partialMessages?: Message[] }[];
};
export const kinds = { DOCUMENT: '文档', VIDEO: '视频', AUTOMATION: '自动化' };
const states: Record<string, string> = {
  AVAILABLE: '可对话',
  PENDING: '待处理',
  PROCESSING: '处理中',
  DRAFT: '草案',
  BLOCKED: '受阻',
  PAUSED: '已暂停',
  WAITING: '等待中',
  DISCARDED: '已放弃',
  EXPIRED: '已过期',
  WAITING_INPUT: '等待输入',
  NEW: '待审核',
  SHIPPED: '已发货',
  READY: '待履约',
  OPEN: '待认领',
  RESOLVED: '已解决',
  REJECTED: '已拒绝',
  PARSING: '解析中',
  PENDING_SUBMISSION: '已受理',
  QUEUED: '排队中',
  IN_PROGRESS: '执行中',
  WORKING: '处理中',
  RUNNING: '执行中',
  MATERIALIZING: '交付中',
  RETRY_WAIT: '等待重试',
  WAITING_CONFIRMATION: '待确认',
  VERIFICATION_FAILED: '待复核',
  CONFIRMED: '已确认',
  GOOD: '已解析',
  RECOGNIZED: '已识别',
  GENERATED: '已交付',
  COMPLETED: '已完成',
  SUCCEEDED: '已完成',
  FAILED: '失败',
  UNSUPPORTED: '格式不支持',
  BUDGET_EXHAUSTED: '超出预算',
  CANCEL_REQUESTED: '取消中',
  CANCELLED: '已取消',
  SUPERSEDED: '已替换',
  TIMED_OUT: '已超时',
};
export function status(code: string) {
  return states[code] ?? code;
}
export function group(code: string) {
  if (
    [
      'PARSING',
      'PENDING_SUBMISSION',
      'QUEUED',
      'IN_PROGRESS',
      'WORKING',
      'RUNNING',
      'MATERIALIZING',
      'RETRY_WAIT',
      'CANCEL_REQUESTED',
    ].includes(code)
  )
    return '进行中';
  if (['WAITING_CONFIRMATION', 'VERIFICATION_FAILED'].includes(code)) return '待确认';
  if (['CONFIRMED', 'GOOD', 'RECOGNIZED', 'GENERATED', 'COMPLETED', 'SUCCEEDED'].includes(code))
    return '已完成';
  return '其他';
}
export function originOf(input: string, lan: boolean) {
  const url = new URL(input.trim());
  const local =
    /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
      url.hostname,
    );
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' && !(lan && local && url.protocol === 'http:'))
  )
    throw Error('请输入 HTTPS 服务根地址，不含路径');
  return url.origin;
}
export function stamp(iso: string) {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toTimeString().slice(0, 5)
    : d.getMonth() + 1 + '月' + d.getDate() + '日';
}
export function problem(e: unknown) {
  return e instanceof Error ? e.message : '操作失败，请重试';
}

export type Agent = {
  agentId: string;
  displayName: string;
  domain: string;
  summary: string;
  tags: string[];
  runtimeType: string;
  enabled: boolean;
};
export type Prompt = { id: number; name: string; isDefault: boolean };
export type Child = {
  sessionId: string;
  displayName: string;
  assignment: string;
  status: string;
  displayOrder: number;
};
export type TeamSession = {
  homeserverUrl: string;
  roomId: string;
  managerUserId: string;
  workerUserId: string;
  springWorkerUserId: string;
  accessToken: string;
  userId: string;
};
export type Entry = { id: string; type: 'reasoning' | 'step'; chunks?: string[]; stepId?: string };
export type Step = {
  id: string;
  name: string;
  status: string;
  arguments?: Record<string, unknown>;
  result?: string;
};
export type Progress = {
  runId: string;
  status: string;
  entries: Entry[];
  steps: Step[];
  reasoning?: string;
  answerStarted?: boolean;
  startedAt?: number;
  processEndedAt?: number;
  replacesPrevious?: boolean;
};
export type Plan = {
  version: number;
  goal: string;
  deliverable: string;
  state: string;
  steps: {
    id: string;
    title: string;
    status: string;
    expected: string;
    result?: string;
    blocker?: string;
    artifact?: { fileName: string; downloadUrl: string };
  }[];
};
export type OrderJob = { id: string; status: string; errorMessage?: string };
export type Order = {
  revision: number;
  actions: string[];
  id: string;
  title: string;
  stage: string;
  amountCents: number;
  tickets: { id: string; title: string; status: string }[];
  decisions: { id: string; detail: string; status: string }[];
};
export type Chart = {
  title: string;
  table?: { columns: string[]; rows: unknown[][] };
  option?: { series?: { name?: string; data?: unknown[] }[] };
};
export type CardContent = Partial<Progress> & {
  anchorMessageId?: string;
  anchorPlacement?: string;
  turnAnchorMessageId?: string;
  message?: Message;
  text?: string;
  subagent?: Child;
  plan?: Plan;
  order?: Order;
  generation?: string;
  threadId?: string;
  ticketId?: string;
  decisionId?: string;
  chart?: Chart;
  proposal?: Proposal;
  task?: { title: string; fileName: string; status: string };
};
export type Activity = { id: string; activityType: string; content: CardContent };

export type Proposal = {
  id: string;
  name?: string;
  instruction?: string;
  status: string;
  action: string;
  cronExpression?: string;
  zoneId?: string;
  updatedAt?: string;
  anchorMessageId?: string;
  anchorPlacement?: string;
};

const mediaStates = new Set([
  'PENDING',
  'PROCESSING',
  'RUNNING',
  'PENDING_SUBMISSION',
  'IN_PROGRESS',
  'MATERIALIZING',
  'RETRY_WAIT',
]);
export function pendingMedia(message: Message) {
  return (
    message.role === 'assistant' &&
    (message.messageType === 'VIDEO' || message.messageType === 'IMAGE') &&
    mediaStates.has(message.payload?.status ?? '') &&
    !message.resources?.some((r) => r.type?.toUpperCase() === message.messageType)
  );
}
