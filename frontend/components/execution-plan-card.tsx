"use client";

import { createContext, useContext } from "react";
import { z } from "zod";

export const executionPlanActivity = "h-agent.execution-plan";
export const executionPlanSchema = z.object({
  plan: z.object({
    version: z.number(),
    goal: z.string(),
    deliverable: z.string(),
    state: z.enum(["DRAFT", "RUNNING", "BLOCKED", "COMPLETED"]),
    steps: z.array(z.object({
      id: z.string(),
      title: z.string(),
      expected: z.string(),
      status: z.enum(["PENDING", "RUNNING", "BLOCKED", "COMPLETED"]),
      result: z.string().nullish(),
      blocker: z.string().nullish(),
      artifact: z.object({ resourceId: z.string(), fileName: z.string(), downloadUrl: z.string() }).nullish(),
      reused: z.boolean(),
    })),
  }),
});

export const ExecutionPlanActions = createContext<{
  latest: z.infer<typeof executionPlanSchema>["plan"] | undefined;
  running: boolean;
  disabled: boolean;
  submit: (text: string) => void;
} | null>(null);

export function ExecutionPlanCard({ content }: { content: z.infer<typeof executionPlanSchema> }) {
  const { plan } = content;
  const actions = useContext(ExecutionPlanActions);
  const latest = actions?.latest;
  const canContinue = latest?.version === plan.version && latest.state !== "COMPLETED" && plan.state !== "COMPLETED";
  const interrupted = plan.state === "RUNNING" && !actions?.running;
  const planStatus = latest && latest.version > plan.version ? "已修订" : {
    DRAFT: "待开始", RUNNING: interrupted ? "可继续" : "执行中", BLOCKED: "待处理", COMPLETED: "已完成",
  }[plan.state];
  const stepStatus = {
    PENDING: "待执行", RUNNING: interrupted ? "待核实" : "执行中", BLOCKED: "待处理", COMPLETED: "已完成",
  };

  return <article className="agui-card border-indigo-200 bg-indigo-50/60">
    <div className="flex items-center justify-between gap-3 text-xs">
      <h3 className="font-semibold text-indigo-800">执行计划 · 版本 {plan.version}</h3>
      <span>{planStatus}</span>
    </div>
    <p className="mt-2 whitespace-pre-wrap font-medium">{plan.goal}</p>
    <p className="mt-1 whitespace-pre-wrap text-sm text-stone-700">交付要求 · {plan.deliverable}</p>
    <ol className="mt-3 space-y-2">
      {plan.steps.map((step, index) => (
        <li key={step.id} className="rounded-lg bg-white/80 p-3 text-sm">
          <div className="flex justify-between gap-3">
            <p className="font-medium">{index + 1}. {step.title}</p>
            <span className="shrink-0 text-xs text-stone-600">{step.reused ? "复用结果" : stepStatus[step.status]}</span>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-stone-600">{step.expected}</p>
          {step.blocker && step.status === "BLOCKED" ? <p className="mt-2 whitespace-pre-wrap text-amber-900">{step.blocker}</p> : null}
          {step.result ? <details className="mt-2">
            <summary className="cursor-pointer text-indigo-800">步骤结果</summary>
            <p className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words">{step.result}</p>
          </details> : null}
          {step.artifact ? <a className="mt-2 inline-block text-indigo-800 underline" href={step.artifact.downloadUrl} download={step.artifact.fileName}>下载 {step.artifact.fileName}</a> : null}
        </li>
      ))}
    </ol>
    {canContinue && !(plan.state === "RUNNING" && actions?.running) ?
      <button type="button" className="agui-button agui-button-primary mt-3" disabled={actions?.disabled}
        onClick={() => actions?.submit(`继续执行计划（版本 ${plan.version}）`)}
      >{plan.state === "DRAFT" ? "开始执行" : "继续执行"}</button> : null}
  </article>;
}
