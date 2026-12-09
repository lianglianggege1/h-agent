package com.h.backend.chat.infrastructure.ai.plan;

import com.h.backend.chat.domain.agent.AgentStepEventBridge;
import com.h.backend.chat.interfaces.dto.ChatStreamEvent;
import com.h.capabilities.memory.domain.MemoryInvocationContext;
import dev.langchain4j.agentic.scope.ResultWithAgenticScope;
import dev.langchain4j.invocation.InvocationParameters;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.h.backend.chat.infrastructure.ai.plan.ExecutionPlan.*;

public final class PlanExecutionAssistant {
    private static final Set<String> FORMATS = Set.of("docx", "pdf", "md");
    private static final Pattern CONTINUE = Pattern.compile(
            "(?:继续(?:执行)?|开始执行|开始|continue|resume|start)(?:计划（版本 (\\d+)）)?[。.!！]?",
            Pattern.CASE_INSENSITIVE);
    public static final String ATTACHMENTS = "h-agent.plan-attachments";
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(PlanExecutionAssistant.class);
    private final Model model;
    private final Store store;
    private final Files files;
    private final AgentStepEventBridge events;

    PlanExecutionAssistant(Model model, Store store, Files files, AgentStepEventBridge events) {
        this.model = model;
        this.store = store;
        this.files = files;
        this.events = events;
    }

    public ResultWithAgenticScope<String> chat(String memoryId, String message, InvocationParameters parameters) {
        var context = Objects.requireNonNull(MemoryInvocationContext.from(parameters), "Missing execution identity");
        return new ResultWithAgenticScope<>(null, run(context, memoryId, message, parameters));
    }

    private String run(MemoryInvocationContext context, String memoryId, String message, InvocationParameters parameters) {
        ExecutionPlan plan = store.latest(context);
        var resume = CONTINUE.matcher(message.strip());
        if (resume.matches()) {
            if (plan == null) return "请先告诉我需要完成什么任务。";
            if (resume.group(1) != null && !Integer.toString(plan.version()).equals(resume.group(1))) {
                persist(context, memoryId, plan);
                return "这份计划已有新版。请查看当前计划后继续。";
            }
        } else {
            List<String> attachments = parameters.getOrDefault(ATTACHMENTS, List.of());
            Proposal proposal = model.plan("当前计划与执行状态\n" + (plan == null ? "暂无" : plan.planningContext())
                    + "\n\n用户本轮消息\n" + message + "\n本轮所附资料\n" + attachments);
            events.checkpoint(memoryId);
            if (proposal.intent() == Intent.CLARIFY) return requireText(proposal.question(), "补充问题", 2000);
            if (proposal.intent() != Intent.RESUME) {
                plan = createPlan(plan, proposal);
                persist(context, memoryId, plan);
                if (proposal.draft()) return "计划已保存。你可以修改步骤，或选择开始执行。";
            }
        }
        if (plan == null) return "请先告诉我需要完成什么任务。";
        if (plan.state() == State.COMPLETED) {
            persist(context, memoryId, plan);
            return plan.reply();
        }
        return execute(context, memoryId, message, parameters, plan, true);
    }

    private String execute(MemoryInvocationContext context, String memoryId, String message,
                           InvocationParameters parameters, ExecutionPlan plan, boolean allowAdjustment) {
        plan = plan.withState(State.RUNNING);
        persist(context, memoryId, plan);
        for (int i = 0; i < plan.steps().size(); i++) {
            events.checkpoint(memoryId);
            Step previous = plan.steps().get(i);
            if (previous.status() == Status.COMPLETED) continue;
            Task task = previous.task();
            Step step = new Step(task, Status.RUNNING, previous.outcome(), previous.fileTaskId(), null, plan.version());
            plan = plan.update(i, step, State.RUNNING);
            persist(context, memoryId, plan);
            try {
                // A saved document request is replayed with the same key, even if the previous run died during submission.
                if (step.outcome() == null || step.outcome().markdown() == null) {
                    Outcome outcome = model.execute(stepInput(plan, task, message), memoryId, parameters);
                    events.checkpoint(memoryId);
                    if (outcome.blocker() != null && !outcome.blocker().isBlank()) {
                        return block(context, memoryId, plan, i, step, outcome.blocker());
                    }
                    if (outcome.adjustment() != null && !outcome.adjustment().isBlank()) {
                        if (allowAdjustment) {
                            Proposal revision = model.plan("请修订剩余步骤，保留仍有效的产出。\n"
                                    + plan.planningContext() + "\n需要调整的步骤与原因\n"
                                    + task.title() + "\n" + outcome.adjustment());
                            events.checkpoint(memoryId);
                            if (revision.intent() == Intent.REVISE && !revision.draft()) {
                                var revised = createPlan(plan, revision).withState(State.RUNNING);
                                persist(context, memoryId, revised);
                                plan = revised;
                                allowAdjustment = false;
                                i = -1;
                                continue;
                            } else if (revision.intent() == Intent.CLARIFY) {
                                return block(context, memoryId, plan, i, step, revision.question());
                            }
                        }
                        return block(context, memoryId, plan, i, step, outcome.adjustment());
                    }
                    requireText(outcome.result(), "步骤结果", 24000);
                    if (task.format() != null) requireText(outcome.markdown(), "交付文件正文", 120000);
                    if (task.format() == null) outcome = new Outcome(outcome.result(), null, null, null, null);
                    step = new Step(task, Status.RUNNING, outcome, null, null, plan.version());
                    plan = plan.update(i, step, State.RUNNING);
                    persist(context, memoryId, plan);
                }
                Artifact artifact = null;
                if (task.format() != null) {
                    events.checkpoint(memoryId);
                    FileResult file = files.resolve(context, plan.version(), step);
                    step = new Step(task, Status.RUNNING, step.outcome(), file.taskId(), null, plan.version());
                    if (file.artifact() == null) return block(context, memoryId, plan, i, step, file.detail());
                    artifact = file.artifact();
                }
                Outcome completed = new Outcome(step.outcome().result(), null, null, null, null);
                plan = plan.update(i, new Step(task, Status.COMPLETED, completed, step.fileTaskId(),
                        artifact, plan.version()), State.RUNNING);
                persist(context, memoryId, plan);
            } catch (CancellationException stopped) {
                throw stopped;
            } catch (RuntimeException failure) {
                events.checkpoint(memoryId);
                LOG.warn("Plan execution step failed session={} version={} step={}", context.actualSessionId(),
                        plan.version(), task.key(), failure);
                return block(context, memoryId, plan, i, step, "此步骤执行失败，可继续重试或调整计划。");
            }
        }
        events.checkpoint(memoryId);
        String reply = requireText(model.summarize("目标\n" + plan.goal() + "\n交付要求\n" + plan.deliverable()
                + "\n实际结果\n" + results(plan.steps())), "汇总结果", 40000);
        events.checkpoint(memoryId);
        persist(context, memoryId, plan.complete(reply));
        return reply;
    }

    private String block(MemoryInvocationContext context, String memoryId, ExecutionPlan plan, int index,
                         Step step, String reason) {
        Outcome prior = step.outcome();
        String detail = reason == null || reason.isBlank() ? "需要补充信息后才能继续。" : reason;
        Outcome blocked = prior == null || prior.markdown() == null
                ? new Outcome(null, detail, null, null, null)
                : new Outcome(prior.result(), detail, prior.markdown(), prior.fileName(), prior.sourceTaskIds());
        persist(context, memoryId, plan.update(index, new Step(step.task(), Status.BLOCKED, blocked,
                step.fileTaskId(), null, plan.version()), State.BLOCKED));
        return "计划停在「" + step.task().title() + "」。" + detail;
    }

    private void persist(MemoryInvocationContext context, String memoryId, ExecutionPlan plan) {
        store.save(context, plan);
        events.emitTool(memoryId, new ChatStreamEvent("execution_plan", "", null, plan.view()));
    }

    private static ExecutionPlan createPlan(ExecutionPlan previous, Proposal proposal) {
        if (proposal.intent() != Intent.NEW && proposal.intent() != Intent.REVISE) {
            throw new IllegalArgumentException("未知计划操作");
        }
        if (proposal.tasks() == null || proposal.tasks().isEmpty() || proposal.tasks().size() > 8) {
            throw new IllegalArgumentException("计划须包含 1 至 8 个步骤");
        }
        int version = previous == null ? 1 : previous.version() + 1;
        var reusable = new HashMap<String, Step>();
        if (previous != null && proposal.intent() == Intent.REVISE) {
            previous.steps().forEach(step -> reusable.put(step.task().key(), step));
        }
        var keys = new HashSet<String>();
        var retained = new HashSet<String>();
        var steps = new ArrayList<Step>();
        for (Task task : proposal.tasks()) {
            String key = requireText(task.key(), "步骤标识", 64);
            requireText(task.title(), "步骤名称", 120);
            requireText(task.instruction(), "步骤说明", 4000);
            requireText(task.expected(), "预期产出", 1000);
            if (!keys.containsAll(task.dependsOn()) || !keys.add(key)
                    || (task.format() != null && !FORMATS.contains(task.format()))) {
                throw new IllegalArgumentException("步骤依赖或文件格式无效");
            }
            Step old = reusable.get(key);
            if (task.reuse() && old != null && old.status() == Status.COMPLETED && task.matches(old.task())
                    && retained.containsAll(task.dependsOn())) {
                steps.add(old);
                retained.add(key);
            } else {
                steps.add(new Step(task, Status.PENDING, null, null, null, version));
            }
        }
        return new ExecutionPlan(version, requireText(proposal.goal(), "计划目标", 4000),
                requireText(proposal.deliverable(), "交付要求", 2000), State.DRAFT, steps, null);
    }

    private static String stepInput(ExecutionPlan plan, Task task, String message) {
        var dependencies = plan.steps().stream().filter(step -> task.dependsOn().contains(step.task().key())).toList();
        return "目标\n" + plan.goal() + "\n当前用户消息\n" + message + "\n当前步骤\n" + task.instruction()
                + "\n预期产出\n" + task.expected() + "\n文件格式\n" + Objects.toString(task.format(), "无")
                + "\n前序产出\n" + results(dependencies);
    }

    private static String results(List<Step> steps) {
        return steps.stream().map(step -> step.task().title() + "\n" + step.outcome().result()
                + (step.artifact() == null ? "" : "\n文件已交付：" + step.artifact().fileName()))
                .collect(Collectors.joining("\n\n"));
    }

    private static String requireText(String value, String label, int maxLength) {
        if (value == null || value.isBlank() || value.length() > maxLength) {
            throw new IllegalArgumentException(label + "为空或过长");
        }
        return value;
    }

    interface Model {
        Proposal plan(String input);
        Outcome execute(String input, String memoryId, InvocationParameters parameters);
        String summarize(String input);
    }

    interface Store {
        ExecutionPlan latest(MemoryInvocationContext context);
        void save(MemoryInvocationContext context, ExecutionPlan plan);
    }

    interface Files {
        FileResult resolve(MemoryInvocationContext context, int version, Step step);
    }

    record FileResult(String taskId, Artifact artifact, String detail) {}
}
