package com.h.backend.rescue;

import com.h.agent.observability.NoopAgentObservability;
import com.h.backend.chat.application.chart.AgentScopeChartTools;
import com.h.backend.chat.infrastructure.config.HarnessAgentConfig;
import com.h.backend.document.interfaces.tool.AgentScopeDocumentTool;
import com.h.backend.generation.interfaces.tool.AgentScopeTeamGenerationTool;
import com.h.backend.knowledge.interfaces.tool.AgentScopeKnowledgeTools;
import com.h.backend.memory.infrastructure.MemoryExecutionContextResolver;
import com.h.backend.memory.infrastructure.agentscope.MemoryTools;
import com.h.backend.observability.agentscope.AgentScopeObservationInstaller;
import com.h.backend.team.TeamManagerConfig;
import com.h.capabilities.knowledge.application.KnowledgeTools;
import com.h.capabilities.seam.matrix.TeamHumanDirectory;
import com.h.capabilities.seam.matrix.TeamRoomAuthorizer;
import com.h.matrixteam.MatrixClient;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.DistributedStore;
import io.agentscope.harness.agent.filesystem.remote.store.InMemoryStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Opt in with -Drescue.manager.live=true; calls the real model and pilot API, never Matrix. */
@EnabledIfSystemProperty(named="rescue.manager.live",matches="true")
class RescueManagerLiveIT {
    @TempDir Path workspace;
    @Test void productionManagerRetrievesAndAnswersWithoutSendingRoomMessages() throws Exception {
        Path repo=Path.of("").toAbsolutePath();if(repo.endsWith("backend"))repo=repo.getParent();
        Path local=repo.resolve("deploy/lightrag-deploy/pilot/local");
        Properties properties=new Properties();try(var reader=Files.newBufferedReader(local.resolve("rescue-pilot.properties"))){properties.load(reader);}
        Map<String,Object> values=new HashMap<>();properties.forEach((k,v)->values.put(k.toString(),v));
        var settings=new Binder(new MapConfigurationPropertySource(values)).bind("rescue.knowledge",Bindable.of(RescueKnowledgeProperties.class)).get();
        Long user=settings.getAllowedUserIds().iterator().next();String room=settings.getAllowedRoomIds().iterator().next();
        var rooms=mock(TeamRoomAuthorizer.class);when(rooms.canAccess(user,room)).thenReturn(true);
        var rescue=spy(new RescueKnowledge(settings,new ObjectMapper(),rooms));
        var knowledge=new AgentScopeKnowledgeTools(mock(KnowledgeTools.class),new MemoryExecutionContextResolver(null,null));
        ReflectionTestUtils.setField(knowledge,"rescue",rescue);
        var client=mock(MatrixClient.class,invocation->{
            if(invocation.getMethod().getName().startsWith("send"))throw new AssertionError("Live probe must never send Matrix messages");
            if(invocation.getMethod().getName().equals("userId"))return "@manager:matrix.local";
            return org.mockito.Answers.RETURNS_DEFAULTS.answer(invocation);
        });
        // Unrelated chart/document/generation integrations are inert; the production factory,
        // production prompt, production rescue adapter, model and HTTP transport are real.
        var charts=new AgentScopeChartTools(null,null){
            @Override public void register(Toolkit toolkit,java.util.function.Function<RuntimeContext,com.h.capabilities.chart.ChatChartTools.Scope> scope){}
        };
        var harness=new HarnessAgentConfig();var factory=new TeamManagerConfig();
        var store=DistributedStore.builder().agentStateStore(mock(io.agentscope.core.state.AgentStateStore.class,org.mockito.AdditionalAnswers.delegatesTo(new InMemoryAgentStateStore()))).baseStore(new InMemoryStore()).build();
        try(var normal=factory.teamHarnessAgent(harness.harnessModel(),store,harness.harnessCompactionConfig(),harness.harnessMemoryConfig(),harness.harnessToolResultEvictionConfig(),
                client,charts,mock(MemoryTools.class),knowledge,mock(AgentScopeDocumentTool.class),mock(AgentScopeTeamGenerationTool.class),
                new AgentScopeObservationInstaller(NoopAgentObservability.getInstance()),workspace.toString(),"worker","spring-worker",rooms,mock(TeamHumanDirectory.class),rescue,new RescueDelegations());
            var pilot=factory.teamRescueHarnessAgent()){
            assertFalse(normal.getToolkit().getToolNames().contains(RescueKnowledge.NAME));
            assertTrue(pilot.getToolkit().getToolNames().contains(RescueKnowledge.NAME));
            var context=RuntimeContext.builder().userId(user.toString()).sessionId(room).build();context.put("rescue.trusted-team-turn",true);
            var answer=new AtomicReference<String>();
            pilot.streamEvents("Human 消息：请直接调用 search_lightrag_knowledge 检索原文，不要委派或发送消息。事故发生于2026-07-12，请核对维修R-091与事故AR-101：适用哪个SOP版本，现行审批归谁，交接应如何确认？区分历史协调人和现行权限，引用来源标题及日期。",context)
                    .doOnNext(event->{if(event instanceof AgentResultEvent result)answer.set(result.getResult().getTextContent());})
                    .blockLast(Duration.ofMinutes(4));
            String text=answer.get();assertNotNull(text);Files.writeString(local.resolve("manager-agent-live-answer.txt"),text);
            for(String required:List.of("v2","2026-07-12","区域救援组","交接确认","无法确认","授权记录"))assertTrue(text.contains(required),required);
            assertTrue(settings.getSources().stream().allMatch(source->text.contains(source.title())),"must cite all configured source titles");
            assertFalse(text.contains("现行结案审批权归"),"handover ownership must never be promoted into approval authority");
            int bibliography=text.indexOf("References");
            assertTrue(bibliography>0,"must include a References bibliography");
            assertTrue(java.util.regex.Pattern.compile("\\[\\d+\\]").matcher(text.substring(0,bibliography)).find(),"key conclusions must include inline source numbers");
            for(var source:settings.getSources())assertTrue(text.substring(bibliography).contains(source.filePath()),"bibliography must name actual source file: "+source.filePath());
            verify(rescue,atLeastOnce()).search(any(),any());
        }
    }
}
