package com.h.backend.rescue;

import com.h.backend.knowledge.interfaces.tool.*;
import com.h.backend.memory.infrastructure.MemoryExecutionContextResolver;
import com.h.capabilities.knowledge.application.KnowledgeTools;
import com.h.capabilities.memory.application.AgentMemoryContext;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.invocation.*;
import dev.langchain4j.service.tool.*;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.*;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.ObjectMapper;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RescueAdaptersTest {
    final AgentMemoryContext user=new AgentMemoryContext(7L,"root","root","harness","assistant",null,"run");
    @Test void standardAndHarnessExposeQueryOnlyReadOnlyAndRecheckAuthorization(){
        var rescue=mock(RescueKnowledge.class);when(rescue.enabled()).thenReturn(true);when(rescue.allowed(user)).thenReturn(true);
        var provider=new KnowledgeToolProvider(mock(KnowledgeTools.class),new ObjectMapper());ReflectionTestUtils.setField(provider,"rescue",rescue);
        var request=ToolProviderRequest.builder().userMessage(UserMessage.from("hi")).invocationContext(InvocationContext.builder()
                .invocationParameters(InvocationParameters.from(AgentMemoryContext.KEY,user)).build()).build();
        var result=provider.provideTools(request);assertNotNull(result.toolExecutorByName(RescueKnowledge.NAME));verify(rescue,never()).search(any(),any());
        assertEquals(Set.of("query"),((Map<?,?>)RescueKnowledge.SCHEMA.get("properties")).keySet());
        var resolver=mock(MemoryExecutionContextResolver.class);var tools=new AgentScopeKnowledgeTools(mock(KnowledgeTools.class),resolver);ReflectionTestUtils.setField(tools,"rescue",rescue);
        var toolkit=new Toolkit();tools.register(toolkit);assertTrue(toolkit.getTool(RescueKnowledge.NAME).isReadOnly());
        var runtime=RuntimeContext.builder().userId("7").sessionId("root").build();when(resolver.resolve(runtime)).thenReturn(user);when(rescue.search(user,Map.of("query","x"))).thenReturn("denied");
        toolkit.getTool(RescueKnowledge.NAME).callAsync(call(runtime)).block();verify(rescue).search(user,Map.of("query","x"));
    }
    @Test void disabledRegistrationAndTeamWithoutTrustedProvenance(){
        var rescue=mock(RescueKnowledge.class);var resolver=mock(MemoryExecutionContextResolver.class);
        var tools=new AgentScopeKnowledgeTools(mock(KnowledgeTools.class),resolver);ReflectionTestUtils.setField(tools,"rescue",rescue);
        var toolkit=new Toolkit();tools.register(toolkit);assertFalse(toolkit.getToolNames().contains(RescueKnowledge.NAME));
        when(rescue.enabled()).thenReturn(true);tools.registerRescue(toolkit);
        var runtime=RuntimeContext.builder().userId("7").sessionId("!room").build();toolkit.getTool(RescueKnowledge.NAME).callAsync(call(runtime)).block();verifyNoInteractions(resolver);verify(rescue,never()).search(any(),any());
        runtime.put("rescue.trusted-team-turn",true);when(resolver.resolve(runtime)).thenReturn(user);when(rescue.search(any(),any())).thenReturn("ok");toolkit.getTool(RescueKnowledge.NAME).callAsync(call(runtime)).block();verify(rescue).search(user,Map.of("query","x"));
    }
    @Test void provenanceRequiresMatchingServerIssuedRoomTaskWorker(){
        var ledger=new RescueDelegations();assertNull(ledger.owner("!room","task","@worker"));ledger.sent("!room","task",7L,"@worker");
        assertEquals(7L,ledger.owner("!room","task","@worker"));assertNull(ledger.owner("!other","task","@worker"));assertNull(ledger.owner("!room","other","@worker"));assertNull(ledger.owner("!room","task","@human"));
    }
    private ToolCallParam call(RuntimeContext runtime){return ToolCallParam.builder().runtimeContext(runtime).input(Map.of("query","x"))
            .toolUseBlock(ToolUseBlock.builder().id("call").name(RescueKnowledge.NAME).input(Map.of("query","x")).build()).build();}
}
