package com.h.backend.deliverydemo;

import com.h.capabilities.memory.application.AgentMemoryContext;
import com.h.capabilities.shared.infrastructure.ai.ToolSchemas;
import dev.langchain4j.agent.tool.ToolSpecification;
import dev.langchain4j.model.chat.request.json.JsonObjectSchema;
import dev.langchain4j.service.tool.ToolProvider;
import dev.langchain4j.service.tool.ToolProviderRequest;
import dev.langchain4j.service.tool.ToolProviderResult;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.BiFunction;
import java.util.function.Function;

@Component
public final class DeliveryDemoToolProvider implements ToolProvider {
    public static final String CURRENT = "get_demo_delivery_status";
    public static final String SIMULATE = "simulate_demo_delivery_policy";
    public static final String RECORD = "record_demo_delivery_confirmation";
    public static final String PARTICIPATION = "check_demo_partner_participation";
    public static final String INVESTIGATE = "investigate_demo_delivery";
    public static final Set<String> TOOL_NAMES = Set.of(CURRENT, SIMULATE, RECORD, PARTICIPATION, INVESTIGATE);

    private final DeliveryDemo demo;
    private final DeliveryEvidenceQuery evidenceQuery;
    private final ObjectMapper json;

    public DeliveryDemoToolProvider(DeliveryDemo demo, DeliveryEvidenceQuery evidenceQuery, ObjectMapper json) {
        this.demo = demo;
        this.evidenceQuery = evidenceQuery;
        this.json = json;
    }

    @Override
    public ToolProviderResult provideTools(ToolProviderRequest request) {
        var tools = ToolProviderResult.builder();
        if (request == null || request.invocationParameters() == null
                || !(request.invocationParameters().get(AgentMemoryContext.KEY) instanceof AgentMemoryContext context)) {
            return tools.build();
        }

        var session = new DeliveryDemo.Session(context.userId(), context.sessionId());
        add(tools, CURRENT, "查询虚构项目 A、B、C 的当前交付状态、缺项、流水和适用制度原文。"
                        + "追问现在的状态或说客户刚确认时，重新调用此工具。省略 projectId 查询三个项目。",
                Map.of("projectId", string("项目 A、B 或 C")), List.of(),
                args -> demo.current(session, optionalString(args, "projectId")));
        add(tools, SIMULATE, "推演某个制度版本回溯适用于同一客户的项目，返回新增缺项和范围。结果只用于假设。",
                Map.of("version", string("例如星河 V2 对应 xinghe-v2")), List.of("version"),
                args -> demo.simulate(session, optionalString(args, "version")));
        add(tools, RECORD, "仅在用户明确要求录入模拟确认且给出流水号时，写入客户数据负责人确认。"
                        + "用户只说客户刚签署时，调用当前状态查询。此工具只修改本聊天的演示数据。",
                Map.of("projectId", string("项目 A、B 或 C"),
                        "receiptId", string("用户提供的模拟流水号，例如 DEMO-B-001")),
                List.of("projectId", "receiptId"),
                args -> demo.recordConfirmation(session, optionalString(args, "projectId"),
                        optionalString(args, "receiptId")));
        add(tools, PARTICIPATION, "查询星河合作方参会或受托处理原始数据各自的办理条件。用途不明时省略 mode，按返回问题追问。",
                Map.of("mode", Map.of("type", "string", "enum", List.of("meeting", "raw_data"))), List.of(),
                args -> demo.participation(optionalString(args, "mode")));
        add(tools, INVESTIGATE, "三路核对星河演示项目 B：本体和流水核对当前缺项，个人知识库查 V2 补签清单，"
                        + "LightRAG 查历史案例和对应退回记录。用户问补签材料、类似案例或要求本体与两种 RAG 联查时使用。"
                        + "分别引用三路证据，partial 时说明缺哪一路。",
                Map.of(), List.of(), (args, callId) -> evidenceQuery.investigate(context, callId));
        return tools.build();
    }

    private void add(ToolProviderResult.Builder tools, String name, String description,
                     Map<String, ?> properties, List<String> required, Function<JsonNode, Object> action) {
        add(tools, name, description, properties, required, (args, callId) -> action.apply(args));
    }

    private void add(ToolProviderResult.Builder tools, String name, String description,
                     Map<String, ?> properties, List<String> required, BiFunction<JsonNode, String, Object> action) {
        var schema = ToolSchemas.schema(Map.of("type", "object", "properties", properties, "required", required));
        var spec = ToolSpecification.builder().name(name).description(description)
                .parameters((JsonObjectSchema) schema).build();
        tools.add(spec, (call, memoryId) -> {
            try {
                return json.writeValueAsString(action.apply(json.readTree(call.arguments()), call.id()));
            } catch (IllegalArgumentException ex) {
                return json.writeValueAsString(Map.of("status", "invalid_arguments", "message", ex.getMessage()));
            }
        });
    }

    private static Map<String, String> string(String description) {
        return Map.of("type", "string", "description", description);
    }

    private static String optionalString(JsonNode args, String name) {
        if (!args.isObject()) {
            throw new IllegalArgumentException("工具参数必须是 JSON 对象");
        }
        var value = args.get(name);
        if (value == null) {
            return null;
        }
        if (!value.isString() || value.asText().isBlank()) {
            throw new IllegalArgumentException("参数 " + name + " 需要非空字符串");
        }
        return value.asText();
    }

    @Override
    public boolean isDynamic() {
        return true;
    }
}
