package com.h.backend.deliverydemo;

import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

@Service
public final class DeliveryDemo {
    private static final String DATA_OWNER = "customer-data-owner";

    public record Session(long userId, String sessionId) {}
    public record Confirmation(String projectId, String roleId, String role, String receiptId, String confirmedAt) {}
    public record Assessment(String projectId, String customer, String submittedOn, String version,
                             String effectiveFrom, boolean inScope, String status, List<String> missingRoles,
                             List<String> newlyMissingRoles, boolean changedSinceFixture,
                             List<Confirmation> confirmations, DeliveryPolicyGraph.Evidence evidence) {}
    public record Report(String mode, String observedAt, List<Assessment> projects) {}
    public record Participation(String status, String customer, String guidance,
                                DeliveryPolicyGraph.Evidence evidence) {}

    private record Project(String id, String customerId, LocalDate submittedOn, String boundVersion,
                           Confirmation managerConfirmation) {}
    private record ProjectSession(Session session, String projectId) {}

    private static final List<Project> PROJECTS = List.of(
            project("A", "xinghe", "2026-11-29", "xinghe-v1"),
            project("B", "xinghe", "2026-12-02", "xinghe-v2"),
            project("C", "beichen", "2026-12-02", "beichen-v1"));

    private final DeliveryPolicyGraph graph = new DeliveryPolicyGraph();
    private final ConcurrentMap<ProjectSession, Confirmation> ownerConfirmations = new ConcurrentHashMap<>();

    public Report current(Session session, String projectId) {
        return assess(session, projectId, null);
    }

    DeliveryPolicyGraph.EvidenceProfile evidenceProfile(String version) {
        return graph.evidenceProfile(version);
    }

    public Report simulate(Session session, String version) {
        if (version == null || version.isBlank()) {
            throw new IllegalArgumentException("请指定假设制度版本，例如 xinghe-v2");
        }
        return assess(session, null, version.strip().toLowerCase(Locale.ROOT));
    }

    private Report assess(Session session, String projectId, String assumedVersion) {
        Objects.requireNonNull(session);
        var projects = projectId == null || projectId.isBlank() ? PROJECTS : List.of(findProject(projectId));
        var hypothetical = assumedVersion == null ? null : graph.policy(assumedVersion);
        Instant observedAt = Instant.now();
        var results = new ArrayList<Assessment>();

        for (Project project : projects) {
            var official = boundPolicy(project);
            boolean inScope = hypothetical == null || hypothetical.customerId().equals(project.customerId());
            var selected = hypothetical != null && inScope ? hypothetical : official;
            String version = hypothetical != null && inScope ? assumedVersion : project.boundVersion();

            var baseline = List.of(project.managerConfirmation());
            var confirmations = new ArrayList<>(baseline);
            var owner = ownerConfirmations.get(new ProjectSession(session, project.id()));
            if (owner != null) {
                confirmations.add(owner);
            }
            var officialMissing = missing(official, confirmations);
            var selectedMissing = missing(selected, confirmations);
            var newlyMissing = selectedMissing.stream().filter(role -> !officialMissing.contains(role)).toList();
            results.add(new Assessment(project.id(), official.customer(), project.submittedOn().toString(),
                    version, selected.effectiveFrom().toString(), inScope,
                    selectedMissing.isEmpty() ? "ready" : "blocked",
                    selectedMissing.stream().map(DeliveryPolicyGraph.Role::label).toList(),
                    newlyMissing.stream().map(DeliveryPolicyGraph.Role::label).toList(),
                    !officialMissing.equals(missing(official, baseline)),
                    List.copyOf(confirmations), selected.evidence()));
        }
        return new Report(hypothetical == null ? "current" : "hypothetical", observedAt.toString(),
                List.copyOf(results));
    }

    public Confirmation recordConfirmation(Session session, String projectId, String receiptId) {
        Objects.requireNonNull(session);
        var project = findProject(projectId);
        if (receiptId == null || !receiptId.matches("[A-Za-z0-9][A-Za-z0-9-]{0,63}")) {
            throw new IllegalArgumentException("请提供模拟确认流水号，例如 DEMO-B-001");
        }
        var role = boundPolicy(project).roles().stream().filter(item -> item.id().equals(DATA_OWNER))
                .findFirst().orElseThrow(() ->
                        new IllegalArgumentException("该项目的正式制度未要求客户数据负责人确认"));

        return ownerConfirmations.compute(new ProjectSession(session, project.id()), (key, previous) -> {
            if (previous == null) {
                return new Confirmation(project.id(), role.id(), role.label(), receiptId, Instant.now().toString());
            }
            if (previous.receiptId().equals(receiptId)) {
                return previous;
            }
            throw new IllegalArgumentException("此会话已录入客户确认，原流水号为 " + previous.receiptId());
        });
    }

    public Participation participation(String mode) {
        if (mode == null || mode.isBlank()) {
            return new Participation("needs_clarification", "星河", "合作方只参会，还是受托处理客户原始数据？",
                    DeliveryPolicyGraph.evidence("xinghe-interview.txt", "访谈"));
        }
        return graph.participation(mode.strip().toLowerCase(Locale.ROOT));
    }

    private DeliveryPolicyGraph.Policy boundPolicy(Project project) {
        var policy = graph.policy(project.boundVersion());
        if (!project.customerId().equals(policy.customerId()) || project.submittedOn().isBefore(policy.effectiveFrom())) {
            throw new IllegalStateException("演示申请的制度绑定不一致 " + project.id());
        }
        return policy;
    }

    private static List<DeliveryPolicyGraph.Role> missing(DeliveryPolicyGraph.Policy policy, List<Confirmation> confirmations) {
        return policy.roles().stream()
                .filter(role -> confirmations.stream().noneMatch(confirmation -> confirmation.roleId().equals(role.id())))
                .toList();
    }

    private static Project findProject(String id) {
        if (id == null) {
            throw new IllegalArgumentException("请指定项目 A、B 或 C");
        }
        return PROJECTS.stream().filter(project -> project.id().equalsIgnoreCase(id.strip())).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("演示项目可选 A、B 或 C"));
    }

    private static Project project(String id, String customer, String date, String version) {
        return new Project(id, customer, LocalDate.parse(date), version,
                new Confirmation(id, "project-manager", "项目经理", "DEMO-MGR-" + id, date + "T09:00:00+08:00"));
    }

    @PreDestroy
    public void close() {
        graph.close();
    }
}
