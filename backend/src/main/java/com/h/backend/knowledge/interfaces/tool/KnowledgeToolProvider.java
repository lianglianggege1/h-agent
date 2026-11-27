package com.h.backend.knowledge.interfaces.tool;

import com.h.capabilities.knowledge.application.*;
import com.h.capabilities.memory.application.AgentMemoryContext;
import com.h.capabilities.shared.infrastructure.ai.ToolSchemas;
import dev.langchain4j.agent.tool.ToolSpecification;
import dev.langchain4j.model.chat.request.json.JsonObjectSchema;
import dev.langchain4j.service.tool.*;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;
import java.util.Map;

@Component
public class KnowledgeToolProvider implements ToolProvider {
    private final KnowledgeTools knowledge;
    private final ObjectMapper json;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    private com.h.backend.rescue.RescueKnowledge rescue;
    public KnowledgeToolProvider(KnowledgeTools knowledge,ObjectMapper json){this.knowledge=knowledge;this.json=json;}
    @Override public ToolProviderResult provideTools(ToolProviderRequest request) {
        var tools=ToolProviderResult.builder();
        if(request==null || request.invocationParameters()==null) return tools.build();
        Object value=request.invocationParameters().get(AgentMemoryContext.KEY);
        if(!(value instanceof AgentMemoryContext ctx)) return tools.build();
        if(rescue!=null && rescue.allowed(ctx) && !ctx.sessionId().startsWith("!")) {
            var spec=ToolSpecification.builder().name(com.h.backend.rescue.RescueKnowledge.NAME)
                    .description(com.h.backend.rescue.RescueKnowledge.DESCRIPTION)
                    .parameters((JsonObjectSchema)ToolSchemas.schema(com.h.backend.rescue.RescueKnowledge.SCHEMA)).build();
            tools.add(spec,(call,ignored)->rescue.search(ctx,json.readValue(call.arguments(),Map.class)));
        }
        for(var definition:KnowledgeToolContract.definitions()) {
            var spec=ToolSpecification.builder().name(definition.name()).description(definition.description())
                    .parameters((JsonObjectSchema)ToolSchemas.schema(definition.schema())).build();
            tools.add(spec,(call,ignored)->knowledge.execute(ctx,call.id(),definition.name(),json.readValue(call.arguments(),Map.class)));
        }
        return tools.build();
    }
    @Override public boolean isDynamic(){return true;}
}
