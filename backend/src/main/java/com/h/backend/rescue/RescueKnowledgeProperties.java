package com.h.backend.rescue;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import java.util.*;

@Data
@Component
@ConfigurationProperties("rescue.knowledge")
public class RescueKnowledgeProperties {
    private boolean enabled;
    private String baseUrl="http://127.0.0.1:9621";
    private String apiKey="";
    private String workspace="";
    private Set<Long> allowedUserIds=Set.of();
    private Set<String> allowedRoomIds=Set.of();
    private long timeoutMillis=30000;
    private String mode="mix";
    // Null preserves the native LightRAG server defaults.
    private Integer topK;
    private Integer chunkTopK;
    private Integer maxEntityTokens;
    private Integer maxRelationTokens;
    private Integer maxTotalTokens;
    private Boolean enableRerank;
    // H-agent output budgets, applied after native retrieval and reference validation.
    private int maxEvidenceChunks=20;
    private int maxExcerptChars=6000;
    private int maxEvidenceChars=24000;
    private List<Source> sources=List.of();
    public record Source(String filePath,String documentId,String title,String version,
                         String validFrom,String validTo,String resourceRef) {}
}
