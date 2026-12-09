package com.h.backend.deliverydemo;

import com.h.backend.rescue.RescueKnowledge;
import com.h.capabilities.knowledge.application.KnowledgeTools;
import com.h.capabilities.memory.application.AgentMemoryContext;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class DeliveryEvidenceQueryTest {
    private static final AgentMemoryContext CONTEXT =
            new AgentMemoryContext(7L, "chat", "chat", "standard-chat", "assistant", null, "run");

    @Test
    void joinsCurrentPolicyChecklistAndHistoricalCaseWithoutMixingTheirAuthority() {
        var knowledge = mock(KnowledgeTools.class);
        var graphRag = mock(RescueKnowledge.class);
        when(knowledge.execute(eq(CONTEXT), eq("tool-call"), eq("knowledge_search"),
                argThat(args -> args.get("query").toString().contains("xinghe-v2"))))
                .thenReturn("""
                        {"status":"OK","items":[
                          {"title":"delivery-xinghe-v1-checklist.txt","text":"旧版清单","sourceRef":"knowledge:8:1:old"},
                          {"title":"delivery-xinghe-v2-checklist.txt","text":"准备导出字段清单、脱敏复核报告。","sourceRef":"knowledge:9:1:new","version":1}
                        ]}
                        """);
        when(graphRag.searchGraph(eq(CONTEXT), contains("GH-17"))).thenReturn("""
                {"status":"success","evidence":[
                  {"source_file":"uploads/delivery-gh-17-retrospective.txt","excerpt":"GH-17 使用审阅包 PKG-17。","reference_id":"1"},
                  {"source_file":"delivery-pkg-17-return.txt","excerpt":"审阅包 PKG-17 因字段清单和脱敏报告版本不一致退回。","reference_id":"2"},
                  {"source_file":"other-customer.txt","excerpt":"无关客户记录","reference_id":"3"}
                ]}
                """);

        var demo = new DeliveryDemo();
        try {
            var query = new DeliveryEvidenceQuery(demo, knowledge, graphRag, new ObjectMapper());
            var result = query.investigate(CONTEXT, "tool-call");
            assertThat(result.status()).isEqualTo("complete");
            assertThat(result.current().projects().getFirst().missingRoles()).containsExactly("客户数据负责人");
            assertThat(result.current().projects().getFirst().version()).isEqualTo("xinghe-v2");
            assertThat(result.vectorRag().evidence()).extracting(DeliveryEvidenceQuery.Excerpt::source)
                    .containsExactly("delivery-xinghe-v2-checklist.txt");
            assertThat(result.graphRag().evidence()).extracting(DeliveryEvidenceQuery.Excerpt::source)
                    .containsExactly("delivery-gh-17-retrospective.txt", "delivery-pkg-17-return.txt");

            demo.recordConfirmation(new DeliveryDemo.Session(7L, "chat"), "B", "DEMO-B-001");
            var updated = query.investigate(CONTEXT, "tool-call");
            assertThat(updated.current().projects().getFirst().status()).isEqualTo("ready");
            assertThat(updated.graphRag().evidence()).hasSize(2);
        } finally {
            demo.close();
        }
    }
}
