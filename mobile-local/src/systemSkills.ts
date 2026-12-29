// The chart guide follows the local show_chart schema. The delivery demo is reference-only.
import type { Resource } from "./storage";
export const systemSkills: Resource[] = [
  {
    id: "h-agent-chat-charts",
    kind: "技能",
    title: "聊天图表",
    body: "---\nname: h-agent-chat-charts\ndescription: 用聊天中的数据绘图、对比、分析趋势或修改已有图表。\n---\n\n# 聊天图表\n\n先核对数据来源、单位和统计范围。数据缺失时追问，不要自行填零或虚构数据。\n\n- 用 `show_chart` 绘图。类别比较用 bar，时间趋势用 line 或 area，单组非负占比用 pie。\n- 第一组数据写入 rows，其他系列写入等长的 additionalSeries。多组数据按同一维度对齐。\n- 修改上一张图前，先用 `read_chat_chart` 读取实际数据。\n- 仅在工具返回成功后说明图表已显示。需要导出时提示用户从图表卡片导出 CSV。\n",
    enabled: 1,
  },
  {
    id: "h-agent-delivery-demo",
    kind: "技能",
    title: "跨项目交付演示",
    body: "---\nname: h-agent-delivery-demo\ndescription: 查询星河、北辰的 A/B/C 演示项目交付状态，推演新版影响，核对合作方用途，以及联查 B 的制度、补签清单和历史退回案例。\n---\n\n# 跨项目交付演示\n\n1. 查项目目前能否交付、还缺什么或客户刚签是否生效时，调用 `get_demo_delivery_status`。已知项目传 `projectId`，查看全局时省略。每轮读取当前状态，并引用返回的版本、条款与相关确认流水。\n2. 用户问假如新版也应用于存量申请会发生什么时，调用 `simulate_demo_delivery_policy`，传入具体制度版本，例如 `xinghe-v2`。标明结果是假设，指出新增缺项和范围外的项目。\n3. 用户同时明确要求录入模拟确认并提供流水号时，调用 `record_demo_delivery_confirmation`。成功后重新查询该项目，用新返回的状态和流水回答。\n4. 用户问星河合作方怎样参与项目时，调用 `check_demo_partner_participation`。已知用途传 `meeting` 或 `raw_data`。工具返回 `needs_clarification` 时，先问它返回的用途问题。\n5. 用户要交付简报时，先查当前状态，再根据工具结果列出状态变化、待办、条款与流水。需要实际文件时，按当前会话可用的文档能力生成。\n6. 用户问 B 的补签材料、历史退回原因或要求三路联查时，调用 `investigate_demo_delivery`。先用当前流水和制度解释 B 的状态，再引用个人知识库清单和 LightRAG 的历史复盘。只有工具返回 `linkedPackage` 时，才把两份历史资料连成一个案例。用 `vectorRag` 和 `graphRag` 的实际状态说明哪一部分证据缺失。\n",
    enabled: 0,
  },
];
