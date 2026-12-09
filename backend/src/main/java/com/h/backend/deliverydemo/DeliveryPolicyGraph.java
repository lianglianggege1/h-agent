package com.h.backend.deliverydemo;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import org.apache.jena.query.ParameterizedSparqlString;
import org.apache.jena.query.QueryExecution;
import org.apache.jena.rdf.model.Model;
import org.apache.jena.rdf.model.ModelFactory;
import org.apache.jena.riot.Lang;
import org.apache.jena.riot.RDFDataMgr;
import org.apache.jena.shacl.ShaclValidator;
import org.apache.jena.shacl.Shapes;

final class DeliveryPolicyGraph implements AutoCloseable {
    private static final String PREFIXES = """
            PREFIX d: <https://example.org/h-agent/delivery/>
            PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
            """;
    private final Model rules = ModelFactory.createDefaultModel();

    DeliveryPolicyGraph() {
        Model shapes = ModelFactory.createDefaultModel();
        try {
            load(rules, "policies.ttl");
            load(shapes, "shapes.ttl");
            var report = ShaclValidator.get().validate(Shapes.parse(shapes.getGraph()), rules.getGraph());
            if (!report.conforms()) {
                throw new IllegalStateException("交付演示规则未通过 SHACL 校验 " + report.getEntries());
            }
        } catch (RuntimeException ex) {
            rules.close();
            throw ex;
        } finally {
            shapes.close();
        }
    }

    record Evidence(String file, String clause, String quote) {}
    record Role(String id, String label) {}
    record Policy(String customerId, String customer, LocalDate effectiveFrom, List<Role> roles, Evidence evidence) {}
    record EvidenceProfile(String checklistFile, String historicalCase, String caseFile, String reviewFile) {}

    synchronized EvidenceProfile evidenceProfile(String version) {
        var sparql = new ParameterizedSparqlString(PREFIXES + """
                SELECT ?checklist ?caseId ?caseFile ?reviewFile WHERE {
                  ?policy a d:DeliveryPolicy ; d:version ?version ; d:evidenceProfile ?profile .
                  ?profile d:checklistFile ?checklist ; d:historicalCase ?caseId ;
                           d:caseFile ?caseFile ; d:reviewFile ?reviewFile .
                }
                """);
        sparql.setLiteral("version", version);
        try (var query = QueryExecution.create(sparql.asQuery(), rules)) {
            var rows = query.execSelect();
            if (!rows.hasNext()) {
                throw new IllegalStateException("没有为此版本配置演示检索资料 " + version);
            }
            var row = rows.next();
            return new EvidenceProfile(row.getLiteral("checklist").getString(),
                    row.getLiteral("caseId").getString(), row.getLiteral("caseFile").getString(),
                    row.getLiteral("reviewFile").getString());
        }
    }

    synchronized Policy policy(String version) {
        var sparql = new ParameterizedSparqlString(PREFIXES + """
                SELECT ?policy ?customer ?customerLabel ?from ?role ?roleLabel ?file ?clause WHERE {
                    ?policy a d:DeliveryPolicy ; d:version ?version ; d:customer ?customer ;
                            d:effectiveFrom ?from ; d:requiresRole ?role ;
                            d:sourceFile ?file ; d:clause ?clause .
                    ?customer rdfs:label ?customerLabel .
                    ?role rdfs:label ?roleLabel .
                } ORDER BY ?role
                """);
        sparql.setLiteral("version", version);
        try (var query = QueryExecution.create(sparql.asQuery(), rules)) {
            var rows = query.execSelect();
            if (!rows.hasNext()) {
                throw new IllegalArgumentException("未知制度版本 " + version);
            }
            var first = rows.next();
            var policy = first.getResource("policy");
            var roles = new ArrayList<Role>();
            roles.add(new Role(first.getResource("role").getLocalName(), first.getLiteral("roleLabel").getString()));
            while (rows.hasNext()) {
                var row = rows.next();
                if (!policy.equals(row.getResource("policy"))) {
                    throw new IllegalStateException("重复的制度版本 " + version);
                }
                roles.add(new Role(row.getResource("role").getLocalName(), row.getLiteral("roleLabel").getString()));
            }
            return new Policy(first.getResource("customer").getLocalName(), first.getLiteral("customerLabel").getString(),
                    LocalDate.parse(first.getLiteral("from").getLexicalForm()), List.copyOf(roles),
                    evidence(first.getLiteral("file").getString(), first.getLiteral("clause").getString()));
        }
    }

    synchronized DeliveryDemo.Participation participation(String mode) {
        var sparql = new ParameterizedSparqlString(PREFIXES + """
                SELECT ?customerLabel ?condition ?file ?clause WHERE {
                    ?route a d:ParticipationMode ; d:mode ?mode ; d:customer ?customer ;
                           d:requires ?condition ; d:sourceFile ?file ; d:clause ?clause .
                    ?customer rdfs:label ?customerLabel .
                }
                """);
        sparql.setLiteral("mode", mode);
        try (var query = QueryExecution.create(sparql.asQuery(), rules)) {
            var rows = query.execSelect();
            if (!rows.hasNext()) {
                throw new IllegalArgumentException("用途可选 meeting 或 raw_data");
            }
            var row = rows.next();
            return new DeliveryDemo.Participation("defined", row.getLiteral("customerLabel").getString(),
                    row.getLiteral("condition").getString(),
                    evidence(row.getLiteral("file").getString(), row.getLiteral("clause").getString()));
        }
    }

    static Evidence evidence(String file, String clause) {
        try (var input = resource("evidence/" + file)) {
            return new Evidence(file, clause, new String(input.readAllBytes(), StandardCharsets.UTF_8).strip());
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }

    private static void load(Model model, String file) {
        try (var input = resource(file)) {
            RDFDataMgr.read(model, input, Lang.TURTLE);
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }

    private static java.io.InputStream resource(String file) throws IOException {
        var input = DeliveryPolicyGraph.class.getResourceAsStream("/delivery-demo/" + file);
        if (input == null) {
            throw new IOException("缺少交付演示资源 " + file);
        }
        return input;
    }

    @Override
    public synchronized void close() {
        rules.close();
    }
}
