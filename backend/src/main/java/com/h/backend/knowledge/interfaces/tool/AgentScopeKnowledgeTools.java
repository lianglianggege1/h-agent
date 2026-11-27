package com.h.backend.knowledge.interfaces.tool;

import com.h.capabilities.knowledge.application.*;
import com.h.backend.memory.infrastructure.MemoryExecutionContextResolver;
import io.agentscope.core.tool.*;
import io.agentscope.core.message.ToolResultBlock;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;
import java.util.Map;

@Component
public class AgentScopeKnowledgeTools {
    private final KnowledgeTools knowledge;
    private final MemoryExecutionContextResolver identity;
    @org.springframework.beans.factory.annotation.Autowired(required=false)
    private com.h.backend.rescue.RescueKnowledge rescue;
    public AgentScopeKnowledgeTools(KnowledgeTools knowledge,MemoryExecutionContextResolver identity){this.knowledge=knowledge;this.identity=identity;}
    public void register(Toolkit toolkit) {
        registerRescue(toolkit);
        registerPersonal(toolkit);
    }
    public void registerRescue(Toolkit toolkit) {
        if(rescue!=null && rescue.enabled()) toolkit.registerAgentTool(new AgentTool(){
            public String getName(){return com.h.backend.rescue.RescueKnowledge.NAME;}
            public String getDescription(){return com.h.backend.rescue.RescueKnowledge.DESCRIPTION;}
            public Map<String,Object> getParameters(){return com.h.backend.rescue.RescueKnowledge.SCHEMA;}
            public boolean isReadOnly(){return true;}
            public Mono<ToolResultBlock> callAsync(ToolCallParam call){
                return Mono.fromCallable(()->{
                    try {
                        var runtime=call.getRuntimeContext();
                        if(runtime!=null && runtime.getSessionId()!=null && runtime.getSessionId().startsWith("!")
                                && !Boolean.TRUE.equals(runtime.get("rescue.trusted-team-turn")))
                            return ToolResultBlock.text("{\"status\":\"denied\"}");
                        return ToolResultBlock.text(rescue.search(identity.resolve(runtime),call.getInput()));
                    } catch(RuntimeException denied){return ToolResultBlock.text("{\"status\":\"denied\"}");}
                }).subscribeOn(Schedulers.boundedElastic());
            }
        });
    }
    private void registerPersonal(Toolkit toolkit) {
        for(var d:KnowledgeToolContract.definitions()) toolkit.registerAgentTool(new AgentTool(){
            public String getName(){return d.name();}
            public String getDescription(){return d.description();}
            public Map<String,Object> getParameters(){return d.schema();}
            public boolean isReadOnly(){return d.readOnly();}
            public Mono<ToolResultBlock> callAsync(ToolCallParam call){
                return Mono.fromCallable(()->ToolResultBlock.text(knowledge.execute(identity.resolve(call.getRuntimeContext()),
                        call.getToolUseBlock().getId(),d.name(),call.getInput()))).subscribeOn(Schedulers.boundedElastic());
            }
        });
    }
}
