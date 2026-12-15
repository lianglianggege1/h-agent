export type Session = {
  sessionId: string;
  title: string;
  promptId?: number | null;
  approvalMode?: string;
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
    id?: string;
    type?: string;
    fileName: string;
    downloadUrl?: string;
    viewUrl?: string;
    width?: number;
    height?: number;
    fileSize?: number;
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
export type LocalFile = { uri: string; name: string; mimeType?: string };
export type Attachment = LocalFile | { resourceId: string; name: string; mimeType?: string };
export type Canvas = {
  sourceTaskId?: string;
  sourceResourceId?: string;
  revision: number;
  content: string;
  title: string | null;
};
export type Decision = { blockId: string; action: 'CORRECT' | 'ACCEPT'; text?: string };
export type DocTask = {
  resourceId?: string;
  anchorMessageId?: string;
  outputResourceId?: string;
  taskId: string;
  revision: number;
  fileName: string;
  status: string;
  kind: string;
  detail: string;
  resumeStatus: string;
  released: boolean;
  continuationCancelled: boolean;
  downloadUrl?: string;
  pages?: {
    number: number;
    blocks: { id: string; text: string; canAccept: boolean; imageUrl: string }[];
  }[];
};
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
  NONE: '无',
  PAID: '已支付',
  UNPAID: '未支付',
  REFUNDED: '已退款',
  REFUND_FAILED: '退款失败',
  TRANSIT: '配送中',
  DELAYED: '配送停滞',
  DELIVERED: '已签收',
  WAITING_RETURN: '等待退货入库',
  WAITING_DECISION: '等待售后决定',
  CLOSED_REFUNDED: '退款结案',
  CLOSED_REJECTED: '商品已退回',
  REFUND_READY: '待退款',
  LOST: '丢件结案',
  WAITING_PAYMENT: '待支付',
  INVALIDATED: '已失效',
  RESUMED: '已恢复',
  OCR_RUNNING: '识别中',
  VERIFYING: '复核中',
  GENERATING: '生成中',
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
export type AgentNode = {
  nodeId: string;
  name: string;
  description?: string;
  topology: string;
  inputKeys?: string[];
  outputKey?: string;
  condition?: string;
  children: AgentNode[];
};
export type Knowledge = {
  id: number;
  fileName: string;
  status: string;
  segmentCount?: number;
  errorMsg?: string;
};
export type Trial = { id: string; status: string; output?: string; failure?: string };
export type Prompt = { content?: string; id: number; name: string; isDefault: boolean };
export type Child = {
  parentSessionId?: string;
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
  continuable?: boolean;
  elapsedBeforeMs?: number;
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
  payment?: string;
  shipment?: string;
  aftersales?: string;
  tickets: {
    owner?: string;
    condition?: string;
    notes?: string[];
    id: string;
    title: string;
    status: string;
  }[];
  decisions: { amountCents?: number; id: string; detail: string; status: string }[];
};
export type Chart = {
  title: string;
  table?: { columns: string[]; rows: unknown[][] };
  source?: string;
  option?: {
    xAxis?: { data?: unknown[] };
    series?: { type?: string; name?: string; data?: unknown[] }[];
  };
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
  task?: DocTask;
};
export type Activity = { id: string; activityType: string; content: CardContent };

export type Proposal = {
  executionSessionId?: string;
  sourceSessionId?: string;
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

export function supportsCanvas(agentId = 'standard-chat') {
  return ['standard-chat', 'harness-agent', 'plan-execution-assistant'].includes(agentId);
}

export function sessionGroups(
  recent: Session[],
  older: Session[],
  search: string,
  canvas: boolean,
  now = new Date(),
) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const week = new Date(today);
  week.setDate(week.getDate() - 6);
  const query = search.trim().toLowerCase();
  const groups = ['今天', '过去一周', '更早'].map((label) => ({
    label,
    rows: [] as Session[],
  }));
  const unique = new Map([...older, ...recent].map((row) => [row.sessionId, row]));
  for (const row of [...unique.values()].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  )) {
    if (canvas && !supportsCanvas(row.agentId)) continue;
    if (
      query &&
      ![row.title, row.agentDisplayName, row.lastUserMessage]
        .join(' ')
        .toLowerCase()
        .includes(query)
    )
      continue;
    const date = new Date(row.updatedAt);
    groups[date >= today ? 0 : date >= week ? 1 : 2].rows.push(row);
  }
  return groups.filter((group) => group.rows.length);
}
