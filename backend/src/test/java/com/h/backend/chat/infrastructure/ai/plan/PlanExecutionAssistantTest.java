package com.h.backend.chat.infrastructure.ai.plan;

import com.h.capabilities.chat.domain.agent.ChatAgentIds;
import com.h.backend.chat.domain.agent.AgentStepEventBridge;
import com.h.capabilities.memory.domain.MemoryInvocationContext;
import org.junit.jupiter.api.Test;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.service.AiServices;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.List;

import static com.h.backend.chat.infrastructure.ai.plan.ExecutionPlan.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class PlanExecutionAssistantTest {

    @Test
    void chatPublishesDraftThenExecutesInOrderAndSynthesizesFromActualResults() {
        var model = mock(PlanExecutionAssistant.Model.class);
        var bridge = new AgentStepEventBridge();
        var assistant = new PlanExecutionAssistant(model, new InMemoryPlans(), mock(PlanExecutionAssistant.Files.class), bridge);
        var statuses = new ArrayList<String>();
        bridge.registerExecution("memory", event -> statuses.add(event.type()), () -> {});
        var identity = new MemoryInvocationContext(1L, ChatAgentIds.PLAN_EXECUTION, "session", 7L, "session", null);
        var extract = new Task("extract", "提取报价", "读取附件的报价", "报价表", List.of(), null, false);
        var compare = new Task("compare", "比较报价", "比较已提取的报价", "比较结论", List.of("extract"), null, false);
        when(model.plan(anyString())).thenReturn(new Proposal(Intent.NEW, true, "比较报价", "采购建议",
                null, List.of(extract, compare)));
        when(model.execute(anyString(), eq("memory"), any())).thenAnswer(call -> {
            String input = call.getArgument(0);
            if (input.contains("比较已提取的报价")) {
                assertTrue(input.contains("A 的报价是 12 元"));
                return new Outcome("A 排第一", null, null, null, null);
            }
            assertTrue(input.contains("读取附件的报价"));
            return new Outcome("A 的报价是 12 元", null, null, null, null);
        });
        when(model.summarize(anyString())).thenAnswer(call -> {
            String input = call.getArgument(0);
            assertTrue(input.contains("A 的报价是 12 元"));
            assertTrue(input.contains("A 排第一"));
            return "建议选择 A";
        });

        assertTrue(assistant.chat("memory", "先给我计划", identity.toInvocationParameters()).result().contains("计划"));
        verify(model, never()).execute(anyString(), anyString(), any());
        assertEquals(List.of("execution_plan"), statuses);
        assertEquals("建议选择 A", assistant.chat("memory", "开始执行", identity.toInvocationParameters()).result());
        verify(model, times(2)).execute(anyString(), anyString(), any());
    }

    @Test
    void chatKeepsUnaffectedResultsAndCompletesOnlyAfterFileDelivery() {
        var model = mock(PlanExecutionAssistant.Model.class);
        var docs = mock(PlanExecutionAssistant.Files.class);
        var store = new InMemoryPlans();
        var assistant = new PlanExecutionAssistant(model, store, docs, new AgentStepEventBridge());
        var parameters = new MemoryInvocationContext(1L, ChatAgentIds.PLAN_EXECUTION, "session", 7L, "session", null)
                .toInvocationParameters();
        var source = new Task("read", "读取", "提取原始报价", "报价表", List.of(), null, false);
        var compare = new Task("rank", "排序", "按价格排序", "采购排序", List.of("read"), null, false);
        var report = new Task("report", "写报告", "写采购报告", "建议书", List.of("rank"), "docx", false);
        var keepSource = new Task("read", "读取", "提取原始报价", "报价表", List.of(), null, true);
        var newCompare = new Task("rank", "排序", "按交期排序", "采购排序", List.of("read"), null, true);
        var keepReport = new Task("report", "写报告", "写采购报告", "建议书", List.of("rank"), "docx", true);
        when(model.plan(anyString())).thenReturn(
                new Proposal(Intent.NEW, false, "采购对比", "建议书", null, List.of(source, compare, report)),
                new Proposal(Intent.REVISE, false, "交期优先的采购对比", "建议书", null,
                        List.of(keepSource, newCompare, keepReport)));
        when(model.execute(anyString(), eq("memory"), any())).thenAnswer(call -> {
            String input = call.getArgument(0);
            if (input.contains("提取原始报价")) return new Outcome("已提取报价与交期", null, null, null, null);
            if (input.contains("按价格排序")) return new Outcome(null, "需要确认采购标准", null, null, null);
            if (input.contains("当前步骤\n按交期排序")) {
                assertTrue(input.contains("已提取报价与交期"));
                return new Outcome("B 的交期最短", null, null, null, null);
            }
            assertTrue(input.contains("B 的交期最短"));
            return new Outcome("已编写交期建议", null, "# 建议选择 B", "建议书", List.of());
        });
        when(docs.resolve(any(), eq(2), any())).thenAnswer(call -> {
            Step step = call.getArgument(2);
            assertEquals("# 建议选择 B", step.outcome().markdown());
            return step.fileTaskId() == null
                    ? new PlanExecutionAssistant.FileResult("job-1", null, "文档生成中")
                    : new PlanExecutionAssistant.FileResult("job-1",
                            new Artifact("file-1", "建议书.docx", "/api/chat/resources/file-1/download"), null);
        });
        when(model.summarize(contains("文件已交付：建议书.docx"))).thenReturn("建议选择 B，建议书已交付");

        assertTrue(assistant.chat("memory", "分析报价并交付文件", parameters).result().contains("需要确认采购标准"));
        assertTrue(assistant.chat("memory", "改按交期排序", parameters).result().contains("文档生成中"));
        assertEquals(State.BLOCKED, store.plan.state());
        assertEquals(1, store.plan.steps().getFirst().executionVersion());
        verify(model, never()).summarize(anyString());

        assertEquals("建议选择 B，建议书已交付", assistant.chat("memory", "继续执行计划（版本 2）", parameters).result());
        assertEquals(State.COMPLETED, store.plan.state());
        assertEquals("file-1", store.plan.steps().getLast().artifact().resourceId());
        verify(model, times(1)).execute(contains("提取原始报价"), anyString(), any());
        verify(model, times(1)).execute(contains("写采购报告"), anyString(), any());
    }

    @Test
    void productionModelAdapterParsesStructuredPlanAndStateCanRoundTrip() {
        var chatModel = mock(ChatModel.class);
        when(chatModel.chat(any(ChatRequest.class))).thenReturn(ChatResponse.builder().aiMessage(AiMessage.from("""
                {"intent":"NEW","draft":true,"goal":"整理需求","deliverable":"需求清单","question":null,
                 "tasks":[{"key":"read","title":"读资料","instruction":"提取需求","expected":"需求清单",
                           "dependsOn":[],"format":null,"reuse":false}]}
                """)).build());
        var adapter = AiServices.create(PlanExecutionConfig.PlanningModel.class, chatModel);
        var proposal = adapter.plan("先给我计划");
        assertEquals(Intent.NEW, proposal.intent());
        assertEquals("read", proposal.tasks().getFirst().key());

        var plan = new ExecutionPlan(1, proposal.goal(), proposal.deliverable(), State.DRAFT, List.of(
                new Step(proposal.tasks().getFirst(), Status.PENDING, null, null, null, 1)), null);
        var json = JsonMapper.builder().build();
        assertEquals(plan, json.readValue(json.writeValueAsString(plan), ExecutionPlan.class));
    }

    private static final class InMemoryPlans implements PlanExecutionAssistant.Store {
        private ExecutionPlan plan;
        public ExecutionPlan latest(MemoryInvocationContext context) { return plan; }
        public void save(MemoryInvocationContext context, ExecutionPlan value) { plan = value; }
    }
}
