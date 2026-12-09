package com.h.backend.rescue;

import com.h.capabilities.memory.application.AgentMemoryContext;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.*;
import tools.jackson.databind.ObjectMapper;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;

class RescueKnowledgeTest {
    HttpServer server; RescueKnowledgeProperties config; AtomicInteger calls = new AtomicInteger();
    AtomicReference<String> queryRequest=new AtomicReference<>();
    String response; int status; long delay; long bodyDelay;
    final AgentMemoryContext user = new AgentMemoryContext(7L,"root","root","harness","assistant",null,"run");
    @BeforeEach void setup() throws Exception {
        response="{\"status\":\"success\",\"data\":{\"chunks\":[{\"content\":\"raw evidence\",\"reference_id\":\"1\",\"file_path\":\"sop.txt\"}],\"references\":[{\"reference_id\":\"1\",\"file_path\":\"sop.txt\"}],\"entities\":[{\"description\":\"NEVER EXPOSE\"}]}}"; status=200;
        server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/", x->{calls.incrementAndGet(); try {
            if(delay>0) Thread.sleep(delay);
            if(x.getRequestURI().getPath().equals("/query/data"))queryRequest.set(new String(x.getRequestBody().readAllBytes(),StandardCharsets.UTF_8));
            String body=x.getRequestURI().getPath().equals("/health") ? "{\"status\":\"healthy\",\"configuration\":{\"workspace\":\"pilot\",\"storage_workspaces\":{\"kv_storage\":\"pilot\",\"doc_status_storage\":\"pilot\",\"graph_storage\":\"pilot\",\"vector_storage\":\"pilot\"}}}" : response;
            byte[] bytes=body.getBytes(StandardCharsets.UTF_8);x.sendResponseHeaders(status,bytes.length);if(bodyDelay>0)Thread.sleep(bodyDelay);x.getResponseBody().write(bytes);
        } catch(Exception ignored) {} finally {x.close();}});server.start();
        config=new RescueKnowledgeProperties();config.setEnabled(true);config.setBaseUrl("http://127.0.0.1:"+server.getAddress().getPort());config.setWorkspace("pilot");config.setAllowedUserIds(Set.of(7L));
        config.setSources(List.of(new RescueKnowledgeProperties.Source("sop.txt","doc-1","SOP","v1","2025-01-01","2025-12-31","synthetic:sop.txt")));
    }
    @AfterEach void stop(){server.stop(0);}
    RescueKnowledge service(){return new RescueKnowledge(config,new ObjectMapper(),null);}
    @Test void returnsOnlyCatalogBoundRawEvidence(){String result=service().search(user,Map.of("query","rescue"));assertTrue(result.contains("raw evidence"));assertTrue(result.contains("doc-1"));assertTrue(result.contains("2025-12-31"));assertFalse(result.contains("NEVER EXPOSE"));}
    @Test void nativeReferenceIdsLinkEveryExcerptToAnAuthorizedSource() throws Exception {
        var result=new ObjectMapper().readTree(service().search(user,Map.of("query","rescue")));
        assertEquals("1",result.path("evidence").get(0).path("reference_id").asText());
        assertEquals("sop.txt",result.path("evidence").get(0).path("source_file").asText());
        assertEquals(1,result.path("references").size());
        var ref=result.path("references").get(0);
        assertEquals("1",ref.path("reference_id").asText());
        assertEquals("sop.txt",ref.path("source_file").asText());
        assertEquals("SOP",ref.path("title").asText());
        assertEquals("v1",ref.path("version").asText());
        assertTrue(result.path("guidance").asText().contains("References"));
    }
    @Test void referencesAreDeduplicatedAndContainOnlyEvidenceActuallyReturned() throws Exception {
        config.setMaxEvidenceChunks(2);
        var json=new ObjectMapper();
        response=json.writeValueAsString(Map.of("status","success","data",Map.of(
            "references",List.of(Map.of("reference_id","7","file_path","sop.txt"),Map.of("reference_id","9","file_path","private.txt")),
            "chunks",List.of(Map.of("reference_id","7","file_path","sop.txt","content","first"),Map.of("reference_id","7","file_path","sop.txt","content","second"),Map.of("reference_id","9","file_path","private.txt","content","secret")))));
        var result=json.readTree(service().search(user,Map.of("query","x")));
        assertEquals(2,result.path("evidence").size());assertEquals(1,result.path("references").size());
        assertEquals("7",result.path("references").get(0).path("reference_id").asText());
        assertFalse(result.toString().contains("private.txt"));assertFalse(result.toString().contains("secret"));
    }
    @Test void deniesUnknownIdentityBeforeAnyHttp(){assertTrue(service().search(null,Map.of("query","x")).contains("denied"));assertEquals(0,calls.get());}
    @Test void deniesUnknownUserRoomAndQueryScopeBeforeHttp(){var s=service();s.search(new AgentMemoryContext(8L,"x","x","a","a",null,"e"),Map.of("query","x"));s.search(new AgentMemoryContext(7L,"!room","!room","a","a",null,"e"),Map.of("query","x"));s.search(user,Map.of("query","x","workspace","other"));assertEquals(0,calls.get());}
    @Test void noResultsIsDistinctFromUnavailable(){response="{\"status\":\"failure\",\"message\":\"No results\",\"data\":{},\"metadata\":{\"failure_reason\":\"no_results\",\"mode\":\"mix\"}}";assertTrue(service().search(user,Map.of("query","x")).contains("no_results"));status=401;assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));}
    @Test void malformedEnvelopesAreUnavailableEvenWhenTheyClaimNoResults(){
        for(String malformed:List.of(
                "{\"metadata\":{\"failure_reason\":\"no_results\"}}",
                "{\"status\":\"failure\",\"metadata\":{\"failure_reason\":\"no_results\"}}",
                "{\"status\":\"success\",\"data\":{\"chunks\":[{}],\"references\":[{}]}}",
                "{\"status\":\"success\",\"data\":{\"chunks\":[],\"references\":[{}]}}",
                "{\"status\":17,\"data\":{\"chunks\":[],\"references\":[]}}")){
            response=malformed;assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"),malformed);
        }
    }
    @Test void malformedAndTimeoutAreUnavailable(){response="broken";assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));delay=150;config.setTimeoutMillis(20);assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));}
    @Test void searchesAllWorkspaceDocumentsWithoutASourceCatalog() throws Exception {
        config.setSources(List.of());response=response.replace("sop.txt","education.pdf");
        var result=new ObjectMapper().readTree(service().search(user,Map.of("query","毕业院校与主要经历")));
        assertEquals("success",result.path("status").asText());
        assertEquals("raw evidence",result.path("evidence").get(0).path("excerpt").asText());
        assertEquals("education.pdf",result.path("references").get(0).path("source_file").asText());
        assertEquals("education.pdf",result.path("references").get(0).path("title").asText());
        assertEquals("",result.path("references").get(0).path("version").asText());
        assertEquals("",result.path("references").get(0).path("resource_ref").asText());
    }
    @Test void documentCatalogOnlyEnrichesMetadataAndDoesNotFilterOtherTopics() throws Exception {
        response=response.replace("sop.txt","resume.pdf");
        var result=new ObjectMapper().readTree(service().search(user,Map.of("query","职业经历")));
        assertEquals("success",result.path("status").asText());
        assertEquals("resume.pdf",result.path("references").get(0).path("source_file").asText());
        assertFalse(RescueKnowledge.DESCRIPTION.contains("仅限救援"));
        assertEquals("search_lightrag_knowledge",RescueKnowledge.NAME);
    }
    @Test void nativeDefaultsAreNotOverridden() throws Exception {
        service().search(user,Map.of("query","rescue"));
        assertEquals(new ObjectMapper().readTree("{\"query\":\"rescue\",\"mode\":\"mix\"}"),new ObjectMapper().readTree(queryRequest.get()));
    }
    @Test void graphSearchRequiresMixAndNeverSilentlyUsesNaiveMode() {
        config.setMode("naive");
        assertTrue(service().searchGraph(user, "GH-17").contains("graph_mode_required"));
        assertEquals(0, calls.get());
        config.setMode("mix");
        assertTrue(service().searchGraph(user, "GH-17").contains("raw evidence"));
        assertEquals("mix", new ObjectMapper().readTree(queryRequest.get()).path("mode").asText());
    }
    @Test void configuredNativeControlsAreForwardedWithoutChangingTheModelArguments() throws Exception {
        config.setTopK(41);config.setChunkTopK(23);config.setMaxEntityTokens(6000);config.setMaxRelationTokens(8000);config.setMaxTotalTokens(24000);config.setEnableRerank(false);
        service().search(user,Map.of("query","rescue"));
        assertEquals(new ObjectMapper().valueToTree(Map.of("query","rescue","mode","mix","top_k",41,"chunk_top_k",23,"max_entity_tokens",6000,"max_relation_tokens",8000,"max_total_tokens",24000,"enable_rerank",false)),new ObjectMapper().readTree(queryRequest.get()));
        int before=calls.get();assertTrue(service().search(user,Map.of("query","rescue","top_k",100)).contains("invalid_arguments"));assertEquals(before,calls.get());
    }
    @Test void invalidOperatorBudgetsFailBeforeHttp(){
        config.setTopK(0);assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));assertEquals(0,calls.get());
        config.setTopK(1001);assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));assertEquals(0,calls.get());
        config.setTopK(null);config.setMaxEvidenceChars(0);assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));assertEquals(0,calls.get());
    }
    @Test void evidenceBudgetsPreserveNativeOrderAcrossAllWorkspaceSources() throws Exception {
        var json=new ObjectMapper();
        response=json.writeValueAsString(Map.of("status","success","data",Map.of("references",List.of(Map.of("reference_id","bad","file_path","other.txt"),Map.of("reference_id","1","file_path","sop.txt")),"chunks",List.of(
                Map.of("reference_id","bad","file_path","other.txt","content","not registered"),
                Map.of("reference_id","1","file_path","sop.txt","content","abcdefghij"),
                Map.of("reference_id","1","file_path","sop.txt","content","EFGHIJKLMN"),
                Map.of("reference_id","1","file_path","sop.txt","content","0123456789")))));
        config.setMaxEvidenceChunks(2);config.setMaxExcerptChars(4);config.setMaxEvidenceChars(6);
        var evidence=json.readTree(service().search(user,Map.of("query","x"))).path("evidence");
        assertEquals(2,evidence.size());assertEquals("not ",evidence.get(0).path("excerpt").asText());assertEquals("ab",evidence.get(1).path("excerpt").asText());
        config.setMaxEvidenceChars(100);evidence=json.readTree(service().search(user,Map.of("query","x"))).path("evidence");
        assertEquals(2,evidence.size());assertEquals("not ",evidence.get(0).path("excerpt").asText());assertEquals("abcd",evidence.get(1).path("excerpt").asText());
    }
    @Test void openEndedAndUndatedSourcesRemainEvidence(){
        config.setSources(List.of(new RescueKnowledgeProperties.Source("sop.txt","doc-1","SOP","v2","2026-07-01","","synthetic:sop.txt")));
        assertTrue(service().search(user,Map.of("query","x")).contains("raw evidence"));
        config.setSources(List.of(new RescueKnowledgeProperties.Source("sop.txt","doc-1","Incident","v1",null,null,"synthetic:sop.txt")));
        assertTrue(service().search(user,Map.of("query","x")).contains("raw evidence"));
    }
    @Test void bodyDeadlineIsEnforced(){config.setTimeoutMillis(30);bodyDelay=500;long start=System.nanoTime();assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));assertTrue((System.nanoTime()-start)/1000000<400);}
    @Test void rejectsWrongWorkspace(){config.setWorkspace("other");assertTrue(service().search(user,Map.of("query","x")).contains("unavailable"));assertEquals(1,calls.get());}
}
