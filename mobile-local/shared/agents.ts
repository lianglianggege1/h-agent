// Stable SQLite keys on the left, upstream AgentDefinition identifiers on the right.
export const agents = {
  chat: [
    "通用助手",
    "日常问答、读文件和分析图片",
    "standard-chat",
    "通用",
    "提取这份资料的重点和待办",
    "帮我规划一个轻松的周末",
  ],
  team: [
    "协作助手",
    "拆解复杂任务，委派多个助手协作",
    "harness-agent",
    "协作",
    "调研并比较三个方案，最后给出建议",
    "把这个项目拆成一周的执行计划",
  ],
  expert: [
    "专家智能体",
    "根据问题匹配医疗、法律和技术专家",
    "export-assistant",
    "专家服务",
    "诊断 Java SSE 连接为什么总是在 60 秒后断开",
    "从法律和技术角度分析用户数据导出功能",
  ],
  rental: [
    "租车应急协助",
    "了解车辆情况，判断拖车和应急需求",
    "car-rental-assistant",
    "出行服务",
    "我的租车抛锚了，需要拖车",
    "租来的车发生剐蹭，需要哪些信息？",
  ],
  story: [
    "故事创作代理",
    "按主题、受众与文风创作并审稿",
    "story-chat-agent",
    "创作",
    "给小学生写一篇温暖幽默的故事，主题是迷路的机器人",
    "我想写一个关于星空的故事",
  ],
  bank: [
    "银行代理",
    "模拟美元账户存取款，不涉及真实资金",
    "banker-agent",
    "银行",
    "为 Alice 创建余额为 100 美元的演示账户",
    "查询 Alice 的模拟账户余额",
  ],
  plan: [
    "计划执行助手",
    "制定计划并逐步执行，支持修改和继续",
    "plan-execution-assistant",
    "规划",
    "先制定一份产品调研计划，等我确认再执行",
    "分析这份资料并交付一份报告",
  ],
  evening: [
    "晚间规划代理",
    "按心情搭配三组晚餐和电影",
    "evening-planner-agent",
    "规划",
    "今天很累，想安静放松一下",
    "想和朋友一起度过一个轻松的晚上",
  ],
} as const;
export type Mode = keyof typeof agents;
export const modes = Object.keys(agents) as [Mode, ...Mode[]];
export const approvals = {
  DEFAULT: "标准审批",
  EXPLORE: "只读探索",
  ACCEPT_EDITS: "自动接受编辑",
  DONT_ASK: "自动拒绝需审批操作",
  BYPASS: "完全放行",
} as const;
export type Approval = keyof typeof approvals;
export const experts = {
  medical: [
    "医疗专家",
    "处理疾病、症状、药物、治疗和健康照护的明确问题。只提供信息辅助，必要时建议就医，不代替诊断。",
  ],
  legal: [
    "法律专家",
    "处理法律、合同、权利义务、诉讼及隐私合规问题。说明适用地区和事实限制，不代替律师。",
  ],
  technical: [
    "技术专家",
    "处理编程、软件设计、硬件、网络和工程故障问题。给出依据、验证方法和可执行建议。",
  ],
} as const;
export const readableTools = [
  "list_files",
  "read_file",
  "grep_files",
  "knowledge_list",
  "knowledge_read",
  "knowledge_search",
  "read_chat_chart",
  "list_skills",
  "read_skill",
  "parse_document",
  "list_document_inputs",
];
export function canUseTool(mode: Mode, name: string) {
  return (
    mode === "chat" ||
    mode === "team" ||
    (mode === "plan" &&
      (readableTools.includes(name) || name === "generate_document"))
  );
}
export const roles = {
  planner: [
    "任务规划师",
    "拆解目标，标明依赖、优先级、风险和可检验的验收标准。",
  ],
  researcher: [
    "资料研究员",
    "核对资料，区分证据和推断，标注出处与待确认事项。",
  ],
  reviewer: ["代码审查员", "按严重程度列出问题、证据、影响和改进建议。"],
  "general-purpose": [
    "通用协作助手",
    "独立完成指定子任务，说明实际结果和限制。",
  ],
} as const;
export type Work = {
  id: string;
  name: string;
  task: string;
  status: "pending" | "running" | "done" | "failed";
  result?: string;
};
export type Plan = {
  answer?: string;
  goal: string;
  version: number;
  state: "draft" | "running" | "blocked" | "done";
  steps: Work[];
};
