package com.h.backend.chat.infrastructure.ai.plan;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

record ExecutionPlan(int version, String goal, String deliverable, State state, List<Step> steps, String reply) {
    enum State { DRAFT, RUNNING, BLOCKED, COMPLETED }
    enum Status { PENDING, RUNNING, BLOCKED, COMPLETED }
    enum Intent { NEW, REVISE, RESUME, CLARIFY }

    // Model proposals contain logical keys. The orchestrator controls which results are retained.
    record Task(String key, String title, String instruction, String expected, List<String> dependsOn,
                String format, boolean reuse) {
        Task {
            dependsOn = dependsOn == null ? List.of() : List.copyOf(dependsOn);
            format = format == null || format.isBlank() ? null : format.strip().toLowerCase(java.util.Locale.ROOT);
        }

        boolean matches(Task other) {
            return key.equals(other.key) && title.equals(other.title) && instruction.equals(other.instruction)
                    && expected.equals(other.expected) && dependsOn.equals(other.dependsOn) && Objects.equals(format, other.format);
        }
    }

    record Proposal(Intent intent, boolean draft, String goal, String deliverable, String question, List<Task> tasks) {}

    record Outcome(String result, String blocker, String markdown, String fileName, List<String> sourceTaskIds,
                   String adjustment) {
        Outcome(String result, String blocker, String markdown, String fileName, List<String> sourceTaskIds) {
            this(result, blocker, markdown, fileName, sourceTaskIds, null);
        }
    }

    record Artifact(String resourceId, String fileName, String downloadUrl) {}

    record Step(Task task, Status status, Outcome outcome, String fileTaskId,
                Artifact artifact, int executionVersion) {}

    ExecutionPlan {
        steps = List.copyOf(steps);
    }

    ExecutionPlan withState(State next) {
        return new ExecutionPlan(version, goal, deliverable, next, steps, reply);
    }

    ExecutionPlan update(int index, Step step, State next) {
        var updated = new ArrayList<>(steps);
        updated.set(index, step);
        return new ExecutionPlan(version, goal, deliverable, next, updated, reply);
    }

    ExecutionPlan complete(String response) {
        return new ExecutionPlan(version, goal, deliverable, State.COMPLETED, steps, response);
    }

    String planningContext() {
        return view() + "\n步骤定义（保留已完成步骤时原样使用）\n"
                + steps.stream().map(Step::task).toList();
    }

    View view() {
        return new View(version, goal, deliverable, state, steps.stream().map(step -> new StepView(
                step.task.key(), step.task.title(), step.task.expected(), step.status,
                step.outcome == null ? null : brief(step.outcome.result, 1200),
                step.outcome == null ? null : brief(step.outcome.blocker, 1200),
                step.artifact, step.executionVersion < version)).toList());
    }

    private static String brief(String value, int limit) {
        return value == null || value.length() <= limit ? value : value.substring(0, limit) + "…";
    }

    record View(int version, String goal, String deliverable, State state, List<StepView> steps) {}

    record StepView(String id, String title, String expected, Status status, String result,
                    String blocker, Artifact artifact, boolean reused) {}
}
