package com.h.backend.rescue;

import com.h.backend.team.*;
import com.h.capabilities.seam.matrix.*;
import com.h.matrixteam.*;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.HarnessAgent;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RescueTeamBoundaryTest {
    @Test void humanSenderWinsForgedOwnerAndOrdinaryUsersRetainNormalManager(){
        var normal=mock(HarnessAgent.class);var pilot=mock(HarnessAgent.class);var client=mock(MatrixClient.class);var directory=mock(TeamHumanDirectory.class);var rescue=mock(RescueKnowledge.class);var ledger=new RescueDelegations();when(rescue.enabled()).thenReturn(true);
        when(client.userId()).thenReturn("@manager");when(directory.isHuman("@u7")).thenReturn(true);when(directory.userIdOfMatrix("@u7")).thenReturn(7L);when(rescue.isPilotUser(7L)).thenReturn(true);when(rescue.allowedRoom(7L,"!pilot")).thenReturn(true);
        when(pilot.streamEvents(anyString(),any(RuntimeContext.class))).thenReturn(Flux.empty());when(normal.streamEvents(anyString(),any(RuntimeContext.class))).thenReturn(Flux.empty());
        var handler=new TeamManagerHandler(normal,client,directory);handler.configureRescue(rescue,ledger,pilot);
        handler.handle(message("!pilot","@u7",null,null,"999"));
        var context=ArgumentCaptor.forClass(RuntimeContext.class);verify(pilot).streamEvents(anyString(),context.capture());assertEquals("7",context.getValue().getUserId());assertEquals(Boolean.TRUE,context.getValue().get("rescue.trusted-team-turn"));verifyNoInteractions(normal);
        when(directory.isHuman("@other")).thenReturn(true);when(directory.userIdOfMatrix("@other")).thenReturn(9L);handler.handle(message("!ordinary","@other",null,null,null));verify(normal).streamEvents(anyString(),any(RuntimeContext.class));
    }
    @Test void workerCannotEnterPilotWithoutMatchingSentDelegation(){
        var normal=mock(HarnessAgent.class);var pilot=mock(HarnessAgent.class);var client=mock(MatrixClient.class);var directory=mock(TeamHumanDirectory.class);var rescue=mock(RescueKnowledge.class);var ledger=new RescueDelegations();when(rescue.enabled()).thenReturn(true);
        when(directory.resolveOwner("@worker","7")).thenReturn(null);
        when(client.userId()).thenReturn("@manager");when(rescue.isPilotUser(7L)).thenReturn(true);when(rescue.allowedRoom(7L,"!pilot")).thenReturn(true);when(pilot.streamEvents(anyString(),any(RuntimeContext.class))).thenReturn(Flux.empty());
        var handler=new TeamManagerHandler(normal,client,directory);handler.configureRescue(rescue,ledger,pilot);
        handler.handle(message("!pilot","@worker",TeamProtocol.KIND_REPORT,"task","7"));verifyNoInteractions(pilot);
        ledger.sent("!pilot","task",7L,"@worker");handler.handle(message("!pilot","@worker",TeamProtocol.KIND_REPORT,"task","999"));verify(pilot).streamEvents(anyString(),any(RuntimeContext.class));
    }
    @Test void legacyCallbacksAndBotDirectMessagesRetainOrdinaryFallback(){
        var normal=mock(HarnessAgent.class);var pilot=mock(HarnessAgent.class);var client=mock(MatrixClient.class);var directory=mock(TeamHumanDirectory.class);var rescue=mock(RescueKnowledge.class);
        when(rescue.enabled()).thenReturn(true);when(client.userId()).thenReturn("@manager");
        when(directory.resolveOwner("@worker","9")).thenReturn(9L);when(normal.streamEvents(anyString(),any(RuntimeContext.class))).thenReturn(Flux.empty());
        var handler=new TeamManagerHandler(normal,client,directory);handler.configureRescue(rescue,new RescueDelegations(),pilot);
        handler.handle(message("!ordinary","@worker",TeamProtocol.KIND_REPORT,null,"9"));
        handler.handle(message("!dm","@worker",null,null,"9"));
        var context=ArgumentCaptor.forClass(RuntimeContext.class);verify(normal,times(2)).streamEvents(anyString(),context.capture());
        assertTrue(context.getAllValues().stream().allMatch(c->"9".equals(c.getUserId()) && !Boolean.TRUE.equals(c.get("rescue.trusted-team-turn"))));verifyNoInteractions(pilot);
    }
    @Test void pilotUserStaysIsolatedInUngrantRoomAndWithForgedWorkerOrigin(){
        var normal=mock(HarnessAgent.class);var pilot=mock(HarnessAgent.class);var client=mock(MatrixClient.class);var directory=mock(TeamHumanDirectory.class);var rescue=mock(RescueKnowledge.class);
        when(rescue.enabled()).thenReturn(true);when(rescue.isPilotUser(7L)).thenReturn(true);when(client.userId()).thenReturn("@manager");
        when(directory.isHuman("@u7")).thenReturn(true);when(directory.userIdOfMatrix("@u7")).thenReturn(7L);when(directory.resolveOwner("@worker","7")).thenReturn(7L);
        when(pilot.streamEvents(anyString(),any(RuntimeContext.class))).thenReturn(Flux.empty());
        var handler=new TeamManagerHandler(normal,client,directory);handler.configureRescue(rescue,new RescueDelegations(),pilot);
        handler.handle(message("!ungranted","@u7",null,null,"9"));
        handler.handle(message("!pilot","@worker",TeamProtocol.KIND_REPORT,"fake","7"));
        var context=ArgumentCaptor.forClass(RuntimeContext.class);verify(pilot,times(2)).streamEvents(anyString(),context.capture());
        assertTrue(context.getAllValues().stream().noneMatch(c->Boolean.TRUE.equals(c.get("rescue.trusted-team-turn"))));
        assertEquals("!ungranted:untrusted",context.getAllValues().get(0).getSessionId());assertEquals("!pilot:untrusted",context.getAllValues().get(1).getSessionId());verifyNoInteractions(normal);
    }
    @Test void untrustedFallbackCannotReadPilotHistoryOrDelegate(){
        var client=mock(MatrixClient.class);when(client.userId()).thenReturn("@manager:local");var rescue=mock(RescueKnowledge.class);when(rescue.enabled()).thenReturn(true);when(rescue.allowedRoom(7L,"!pilot")).thenReturn(true);
        var tools=new TeamManagerTools(client,Map.of("worker","@worker:local"),mock(TeamRoomAuthorizer.class),mock(TeamHumanDirectory.class));tools.configureRescue(rescue,new RescueDelegations());
        var context=RuntimeContext.builder().userId("7").sessionId("!pilot").build();
        assertTrue(tools.readHistory(context,20,null,null).contains("无权"));tools.delegate(context,"secret","worker");
        verify(client,never()).sendText(anyString(),anyString(),anyList(),any(),any(),any());
    }
    @Test void pilotCannotSendToOtherRoomsOrCreateDirectMessages(){
        var client=mock(MatrixClient.class);when(client.userId()).thenReturn("@manager:local");var authorizer=mock(TeamRoomAuthorizer.class);var directory=mock(TeamHumanDirectory.class);var rescue=mock(RescueKnowledge.class);when(rescue.enabled()).thenReturn(true);when(rescue.isPilotUser(7L)).thenReturn(true);when(rescue.allowedRoom(7L,"!pilot")).thenReturn(true);
        var tools=new TeamManagerTools(client,Map.of("worker","@worker:local"),authorizer,directory);tools.configureRescue(rescue,new RescueDelegations());var context=RuntimeContext.builder().userId("7").sessionId("!pilot").build();
        tools.messageMember(context,"worker","secret",true,null);tools.shareToRoom(context,"!other","secret",null,null);verify(client,never()).sendText(anyString(),anyString(),anyList(),any(),any(),any());
    }
    private TeamMessage message(String room,String sender,String kind,String task,String origin){return new TeamMessage("event",room,sender,"hello",List.of(),false,kind,task,"m.text",null,null,0,origin);}
}
