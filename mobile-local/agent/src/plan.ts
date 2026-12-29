import { z } from "zod";
import type { chat } from "./graph.ts";
import type { Generate, Structured } from "./workflows.ts";
import type { Emit } from "./models.ts";
import type { Plan } from "../../shared/agents.ts";

const item = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(120),
  task: z.string().min(1).max(4000),
});
export const planSchema = z.object({
  answer: z.string().optional(),
  goal: z.string().min(1).max(4000),
  version: z.number().int().positive(),
  state: z.enum(["draft", "running", "blocked", "done"]),
  steps: z
    .array(
      item.extend({
        status: z.enum(["pending", "running", "done", "failed"]),
        result: z.string().max(24000).optional(),
      }),
    )
    .min(1)
    .max(8),
});
const proposal = z.object({
  intent: z.enum(["NEW", "REVISE", "RESUME", "CLARIFY"]),
  goal: z.string(),
  draft: z.boolean(),
  question: z.string(),
  steps: z
    .array(item.extend({ dependsOn: z.array(z.string()), reuse: z.boolean() }))
    .max(8),
});
const resume =
  /^(?:继续(?:执行)?|开始执行|开始|continue|resume|start)(?:计划（版本 (\d+)）)?[。.!！]?$/i;
export async function executePlan(
  input: z.infer<typeof chat>,
  generate: Generate,
  structured: Structured,
  emit: Emit,
  signal: AbortSignal,
  local: boolean,
) {
  const reply = (text: string) => emit({ type: "delta", text });
  let plan: Plan | undefined = input.plan;
  const save = () =>
    emit({
      type: "step",
      label: "执行计划 · 版本 " + plan!.version,
      plan: structuredClone(plan),
    });
  const match = resume.exec(input.text);
  if (match?.[1] && Number(match[1]) !== plan?.version)
    return reply("这份计划已有新版。请查看当前计划后继续。");
  if (!match) {
    const p = await structured(
      proposal,
      "计划执行助手。创建 NEW、修改 REVISE、继续 RESUME 或追问 CLARIFY。创建或修改时给出目标和一至八步，id 唯一且依赖只能引用前序步骤。只有用户要求先看计划或确认时 draft 为真。reuse 仅用于原样保留已完成步骤。仅为分析研究、阅读资料和按要求交付文档制定步骤。",
      JSON.stringify({
        current: plan && {
          ...plan,
          steps: plan.steps.map((s) => ({ ...s, result: undefined })),
        },
        request: input.text,
      }),
    );
    if (p.intent === "CLARIFY")
      return reply(p.question || "需要完成什么任务？");
    if (p.intent !== "RESUME") {
      if (!p.steps.length || !p.goal.trim())
        return reply("请补充任务目标或交付要求。");
      const ids = new Set<string>(),
        kept = new Set<string>();
      const steps: Plan["steps"] = [];
      for (const { id, name, task, dependsOn, reuse } of p.steps) {
        if (ids.has(id) || dependsOn.some((k) => !ids.has(k)))
          return reply("计划步骤或依赖无效，请调整后再试。");
        ids.add(id);
        const old = plan?.steps.find(
          (s) => s.id === id && s.name === name && s.task === task,
        );
        if (
          p.intent === "REVISE" &&
          reuse &&
          old?.status === "done" &&
          dependsOn.every((k) => kept.has(k))
        ) {
          kept.add(id);
          steps.push(old);
        } else steps.push({ id, name, task, status: "pending" });
      }
      plan = {
        goal: p.goal.slice(0, 4000),
        version: (plan?.version ?? 0) + 1,
        state: "draft",
        steps,
      };
      save();
      if (p.draft) return reply("计划已保存。你可以修改步骤，或选择开始执行。");
    }
  }
  if (!plan) return reply("请先告诉我需要完成什么任务。");
  if (plan.state === "done" && plan.answer) return reply(plan.answer);
  for (const step of plan.steps) {
    if (step.status === "done") continue;
    signal.throwIfAborted();
    plan.state = "running";
    step.status = "running";
    save();
    try {
      const previous = plan.steps
        .filter((s) => s.status === "done")
        .map((s) => s.result)
        .join("\n");
      const result = await generate(
        "计划执行助手。只完成当前步骤，返回实际成果。需要补充信息或无法执行时以「受阻」开头说明原因。不要声称已执行未调用的工具。",
        plan.goal +
          "\n之前的成果：" +
          previous.slice(local ? -900 : -12000) +
          "\n当前步骤：" +
          step.task,
        { tools: "deliver" },
      );
      if (!result.trim() || /^受阻|^「受阻/.test(result)) throw Error(result);
      step.result = result.slice(0, 24000);
      step.status = "done";
      save();
    } catch (error) {
      signal.throwIfAborted();
      step.status = "failed";
      plan.state = "blocked";
      save();
      return reply(
        "计划停在「" +
          step.name +
          "」。" +
          (error instanceof Error && /^受阻|^「受阻/.test(error.message)
            ? error.message
            : "本步未完成，可补充要求或继续执行。"),
      );
    }
  }
  const results = plan.steps
    .map((step) => step.name + "：" + step.result)
    .join("\n");
  plan.answer = await generate(
    "计划交付助手。只依据实际步骤结果汇总，保留重要细节。仅在工具已交付时提及文件。",
    plan.goal + "\n" + results.slice(local ? -1400 : -24000),
  );
  signal.throwIfAborted();
  plan.state = "done";
  save();
  reply(plan.answer);
}
