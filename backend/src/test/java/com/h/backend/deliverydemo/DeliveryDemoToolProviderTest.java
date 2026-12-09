package com.h.backend.deliverydemo;

import com.h.backend.rescue.RescueKnowledge;
import com.h.capabilities.knowledge.application.KnowledgeTools;
import com.h.capabilities.memory.application.AgentMemoryContext;
import dev.langchain4j.agent.tool.ToolExecutionRequest;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.invocation.InvocationContext;
import dev.langchain4j.invocation.InvocationParameters;
import dev.langchain4j.service.tool.ToolProviderRequest;
import dev.langchain4j.service.tool.ToolProviderResult;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class DeliveryDemoToolProviderTest {
    @Test
    void combinedToolStillReturnsTheCurrentDecisionWhenRetrievalCannotLinkTheCase() {
        var json = new ObjectMapper();
        var demo = new DeliveryDemo();
        try {
            var knowledge = mock(KnowledgeTools.class);
            when(knowledge.execute(any(), eq("demo-call"), eq("knowledge_search"), anyMap()))
                    .thenReturn("{\"status\":\"UNAVAILABLE\"}");
            var graph = mock(RescueKnowledge.class);
            when(graph.searchGraph(any(), contains("GH-17"))).thenReturn("""
                    {"status":"success","evidence":[
                      {"source_file":"delivery-gh-17-retrospective.txt","excerpt":"GH-17 使用 PKG-17。","reference_id":"1"},
                      {"source_file":"delivery-pkg-17-return.txt","excerpt":"PKG-91 退回。","reference_id":"2"}
                    ]}
                    """);
            var provider = new DeliveryDemoToolProvider(demo, new DeliveryEvidenceQuery(demo, knowledge, graph, json), json);
            var result = call(provider.provideTools(request("evidence-chat")), "investigate_demo_delivery", "{}", json);

            assertThat(result.get("status").asString()).isEqualTo("partial");
            assertThat(result.get("current").get("projects").get(0).get("status").asString()).isEqualTo("blocked");
            assertThat(result.get("vectorRag").get("status").asString()).isEqualTo("unavailable");
            assertThat(result.get("graphRag").get("status").asString()).isEqualTo("incomplete_case");
            assertThat(result.get("linkedPackage").isNull()).isTrue();
        } finally {
            demo.close();
        }
    }

    @Test
    void simulationLeavesOfficialTermsIntactAndRecordedConfirmationChangesTheNextAnswer() {
        var json = new ObjectMapper();
        var demo = new DeliveryDemo();
        try {
            var provider = new DeliveryDemoToolProvider(demo, mock(DeliveryEvidenceQuery.class), json);
            var tools = provider.provideTools(request("delivery-chat"));
            var simulation = call(tools, "simulate_demo_delivery_policy", """
                    {"version":"xinghe-v2"}
                    """, json);
            var projects = simulation.get("projects");
            assertThat(simulation.get("mode").asString()).isEqualTo("hypothetical");
            assertThat(projects.get(0).get("newlyMissingRoles").get(0).asString()).isEqualTo("客户数据负责人");
            assertThat(projects.get(1).get("newlyMissingRoles").size()).isZero();
            assertThat(projects.get(2).get("inScope").asBoolean()).isFalse();

            var current = call(tools, "get_demo_delivery_status", "{}", json).get("projects");
            assertThat(current.get(0).get("version").asString()).isEqualTo("xinghe-v1");
            assertThat(current.get(1).get("status").asString()).isEqualTo("blocked");

            String confirmation = """
                    {"projectId":"B","receiptId":"DEMO-B-001"}
                    """;
            var event = call(tools, "record_demo_delivery_confirmation", confirmation, json);
            assertThat(call(tools, "record_demo_delivery_confirmation", confirmation, json)).isEqualTo(event);

            var updated = call(tools, "get_demo_delivery_status", "{\"projectId\":\"B\"}", json)
                    .get("projects").get(0);
            assertThat(updated.get("status").asString()).isEqualTo("ready");
            assertThat(updated.get("changedSinceFixture").asBoolean()).isTrue();
            assertThat(updated.get("confirmations").get(1).get("receiptId").asString()).isEqualTo("DEMO-B-001");

            var otherChat = provider.provideTools(request("another-chat"));
            assertThat(call(otherChat, "get_demo_delivery_status", "{\"projectId\":\"B\"}", json)
                    .get("projects").get(0).get("status").asString()).isEqualTo("blocked");

            var unspecified = call(tools, "check_demo_partner_participation", "{}", json);
            assertThat(unspecified.get("status").asString()).isEqualTo("needs_clarification");
            var dataWork = call(tools, "check_demo_partner_participation", "{\"mode\":\"raw_data\"}", json);
            assertThat(dataWork.get("guidance").asString()).contains("书面确认");
        } finally {
            demo.close();
        }
    }

    private static ToolProviderRequest request(String chat) {
        var context = new AgentMemoryContext(7L, chat, chat, "standard-chat", "assistant", null, "run");
        return ToolProviderRequest.builder().userMessage(UserMessage.from("看一下演示项目")).invocationContext(
                InvocationContext.builder().invocationParameters(InvocationParameters.from(AgentMemoryContext.KEY, context))
                        .build()).build();
    }

    private static JsonNode call(ToolProviderResult tools, String name, String arguments, ObjectMapper json) {
        return json.readTree(tools.toolExecutorByName(name).execute(ToolExecutionRequest.builder()
                .id("demo-call").name(name).arguments(arguments).build(), "memory"));
    }
}
