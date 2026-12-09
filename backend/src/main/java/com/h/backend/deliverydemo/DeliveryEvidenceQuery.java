package com.h.backend.deliverydemo;

import com.h.backend.rescue.RescueKnowledge;
import com.h.capabilities.knowledge.application.KnowledgeTools;
import com.h.capabilities.memory.application.AgentMemoryContext;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;

@Service
public final class DeliveryEvidenceQuery {
    private static final Pattern PACKAGE_ID = Pattern.compile("\\bPKG-\\d+\\b");

    public record Excerpt(String source, String reference, String revision, String text) {}
    public record Search(String status, List<Excerpt> evidence) {}
    public record Investigation(String status, DeliveryDemo.Report current, String historicalCase,
                                String linkedPackage, Search vectorRag, Search graphRag) {}

    private final DeliveryDemo demo;
    private final KnowledgeTools knowledge;
    private final RescueKnowledge graphRag;
    private final ObjectMapper json;

    public DeliveryEvidenceQuery(DeliveryDemo demo, KnowledgeTools knowledge, RescueKnowledge graphRag, ObjectMapper json) {
        this.demo = demo;
        this.knowledge = knowledge;
        this.graphRag = graphRag;
        this.json = json;
    }

    public Investigation investigate(AgentMemoryContext context, String callId) {
        var current = demo.current(new DeliveryDemo.Session(context.userId(), context.sessionId()), "B");
        var project = current.projects().getFirst();
        var profile = demo.evidenceProfile(project.version());
        var checklist = lookup(
                () -> knowledge.execute(context, callId, "knowledge_search", Map.of("query",
                        project.customer() + " " + project.version() + " 客户数据负责人 补签 材料清单 脱敏复核")),
                "OK", "items", "title", "sourceRef", "text", Set.of(profile.checklistFile()));
        var history = lookup(
                () -> graphRag.searchGraph(context, project.customer() + " 历史复盘 " + profile.historicalCase()
                        + " 对应哪份审阅包，为什么被退回？请找到复盘和退回记录。"),
                "success", "evidence", "source_file", "reference_id", "excerpt",
                Set.of(profile.caseFile(), profile.reviewFile()));

        String packageId = sharedPackage(history.evidence(), profile);
        if ("matched".equals(history.status()) && packageId == null) {
            history = new Search("incomplete_case", history.evidence());
        }
        boolean complete = "matched".equals(checklist.status()) && "matched".equals(history.status());
        return new Investigation(complete ? "complete" : "partial", current, profile.historicalCase(),
                packageId, checklist, history);
    }

    private Search lookup(Supplier<String> call, String success, String resultsField, String sourceField,
                          String referenceField, String textField, Set<String> expectedFiles) {
        try {
            var response = json.readTree(call.get());
            String status = response.path("status").asText();
            if (!success.equals(status)) {
                return empty(switch (status) {
                    case "no_results", "denied", "graph_mode_required" -> status;
                    default -> "unavailable";
                });
            }
            if (!response.path(resultsField).isArray()) {
                return empty("unavailable");
            }
            var excerpts = new ArrayList<Excerpt>();
            for (JsonNode hit : response.path(resultsField)) {
                String source = fileName(hit.path(sourceField).asText());
                String text = hit.path(textField).asText();
                String reference = hit.path(referenceField).asText();
                if (expectedFiles.contains(source) && !reference.isBlank() && !text.isBlank()) {
                    excerpts.add(new Excerpt(source, reference, hit.path("version").asText(""),
                            text.substring(0, Math.min(text.length(), 2500))));
                }
            }
            return excerpts.isEmpty() ? empty("no_results") : new Search("matched", List.copyOf(excerpts));
        } catch (RuntimeException ex) {
            return empty("unavailable");
        }
    }

    private static String sharedPackage(List<Excerpt> evidence, DeliveryPolicyGraph.EvidenceProfile profile) {
        var casePackages = evidence.stream()
                .filter(hit -> hit.source().equals(profile.caseFile()) && hit.text().contains(profile.historicalCase()))
                .flatMap(hit -> PACKAGE_ID.matcher(hit.text()).results().map(MatchResult::group))
                .toList();
        return evidence.stream()
                .filter(hit -> hit.source().equals(profile.reviewFile()))
                .flatMap(hit -> PACKAGE_ID.matcher(hit.text()).results().map(MatchResult::group))
                .filter(casePackages::contains)
                .findFirst().orElse(null);
    }

    private static Search empty(String status) {
        return new Search(status, List.of());
    }

    private static String fileName(String path) {
        String normalized = path.replace('\\', '/');
        return normalized.substring(normalized.lastIndexOf('/') + 1);
    }
}
