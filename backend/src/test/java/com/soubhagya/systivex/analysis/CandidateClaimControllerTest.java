package com.soubhagya.systivex.analysis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.soubhagya.systivex.evidence.ClaimFailure;
import com.soubhagya.systivex.evidence.ClaimValidationResult;
import com.soubhagya.systivex.evidence.EvidenceCategory;
import com.soubhagya.systivex.evidence.EvidenceClaim;
import com.soubhagya.systivex.evidence.EvidenceItem;
import com.soubhagya.systivex.evidence.EvidenceMode;
import com.soubhagya.systivex.evidence.EvidencePacket;
import com.soubhagya.systivex.evidence.EvidencePacketAssembler;
import com.soubhagya.systivex.evidence.EvidenceQualification;
import com.soubhagya.systivex.evidence.EvidenceReference;
import com.soubhagya.systivex.evidence.EvidenceSourceStatus;
import com.soubhagya.systivex.evidence.EvidenceTimestamp;
import com.soubhagya.systivex.generation.EvidenceGenerationService;
import com.soubhagya.systivex.generation.GeneratedClaimResult;
import com.soubhagya.systivex.generation.GenerationResult;
import com.soubhagya.systivex.generation.GenerationStatus;
import com.soubhagya.systivex.security.SecurityConfig;
import com.soubhagya.systivex.security.TestJwt;
import com.soubhagya.systivex.security.TestJwtIntegrationConfig;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * D54 PR 5A controller contract through the real {@code SecurityConfig}
 * chain with realistic JWTs (TestJwtIntegrationConfig): 401 unauthenticated,
 * 403 wrong role, TWIN_ANALYZE/TWIN_ADMIN (inherited) reach the controller,
 * fixed safe status mappings, and zero provider/rejected-text disclosure.
 * Zero Docker.
 */
@WebMvcTest(controllers = CandidateClaimController.class)
@Import({TestJwtIntegrationConfig.class, SecurityConfig.class, CandidateClaimService.class})
@TestPropertySource(properties = {
    "systivex.security.jwt.issuer-uri=https://test-issuer",
    "systivex.security.jwt.accepted-audience=systivex",
    "systivex.security.jwt.role-claim=roles",
    "systivex.security.jwt.clock-skew-seconds=60",
    "systivex.security.jwt.allowed-roles=TWIN_READ,TWIN_ANALYZE,TWIN_OPERATOR,TWIN_ADMIN,TWIN_APPROVER"
})
class CandidateClaimControllerTest {

    private static final String PATH = "/api/v1/twin/analysis/claims";
    private static final String REJECTED_SECRET = "REJECTED-SECRET-STATEMENT-TEXT";

    @TestConfiguration(proxyBeanMethods = false)
    @EnableWebSecurity
    static class WebSecurityTestConfig {
    }

    @MockitoBean
    EvidencePacketAssembler assembler;

    @MockitoBean
    EvidenceGenerationService generationService;

    @Autowired
    MockMvc mockMvc;

    private EvidencePacket packet;

    @BeforeEach
    void setUp() {
        packet = new EvidencePacket(
                EvidenceReference.packet(1),
                EvidenceMode.BASELINE,
                List.of(item("E1", "content-E1"), item("E2", "content-E2-UNCITED")),
                EvidencePacket.EvidencePacketLimits.defaults(),
                List.of());
    }

    private static EvidenceItem<String> item(String ref, String content) {
        return new EvidenceItem<>(
                new EvidenceReference(ref),
                EvidenceCategory.OBSERVED_FACT,
                "twin.entity",
                "scope-" + ref,
                "v1",
                List.of(new EvidenceTimestamp("observedAt", Instant.parse("2026-12-25T00:00:00Z"))),
                content,
                List.of(),
                EvidenceQualification.CURRENT,
                EvidenceSourceStatus.AVAILABLE,
                1,
                0);
    }

    private static EvidenceClaim claim(String statement, String ref) {
        return new EvidenceClaim(
                statement,
                EvidenceCategory.OBSERVED_FACT,
                List.of(new EvidenceReference(ref)),
                EvidenceQualification.CURRENT,
                List.of(),
                EvidenceReference.packet(1),
                EvidenceMode.BASELINE);
    }

    private void stubSucceeded() {
        when(assembler.assemble(any())).thenReturn(packet);
        when(generationService.generate(any())).thenReturn(new GenerationResult(
                EvidenceReference.packet(1), EvidenceMode.BASELINE, GenerationStatus.SUCCEEDED,
                List.of(
                        new GeneratedClaimResult(
                                claim("Valid candidate statement", "E1"),
                                ClaimValidationResult.valid(EvidenceQualification.CURRENT)),
                        new GeneratedClaimResult(
                                claim(REJECTED_SECRET, "E2"),
                                ClaimValidationResult.invalid(
                                        ClaimFailure.WORDING, "detail", EvidenceQualification.CURRENT))),
                2, 1, 1));
    }

    private void stubStatus(GenerationStatus status) {
        when(assembler.assemble(any())).thenReturn(packet);
        when(generationService.generate(any())).thenReturn(new GenerationResult(
                EvidenceReference.packet(1), EvidenceMode.BASELINE, status,
                List.of(), 0, 0, 0));
    }

    private String bodyJson() {
        return "{\"mode\":\"BASELINE\",\"rootEntityIds\":[\"" + UUID.randomUUID() + "\"]}";
    }

    private MvcResult performAs(List<String> roles, String body) throws Exception {
        return mockMvc.perform(post(PATH)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + TestJwt.token(roles))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andReturn();
    }

    private static void assertNoLeak(String body) {
        assertThat(body)
                .doesNotContain(REJECTED_SECRET)
                .doesNotContain("11434")
                .doesNotContain("sha256:")
                .doesNotContain("ollama")
                .doesNotContain("Ollama");
    }

    @Test
    void unauthenticatedIs401() throws Exception {
        mockMvc.perform(post(PATH)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(bodyJson()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void readOnlyAndApproverRolesAre403() throws Exception {
        assertThat(performAs(List.of("TWIN_READ"), bodyJson()).getResponse().getStatus())
                .isEqualTo(403);
        assertThat(performAs(List.of("TWIN_APPROVER"), bodyJson()).getResponse().getStatus())
                .isEqualTo(403);
    }

    @Test
    void analyzeRoleSucceedsWithValidOnlyProjectionAndNoLeak() throws Exception {
        stubSucceeded();

        MvcResult result = mockMvc.perform(post(PATH)
                        .header(HttpHeaders.AUTHORIZATION,
                                "Bearer " + TestJwt.token(List.of("TWIN_ANALYZE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(bodyJson()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.advisory").value(true))
                .andExpect(jsonPath("$.humanReviewRequired").value(true))
                .andExpect(jsonPath("$.nonEntailmentNotice").isNotEmpty())
                .andExpect(jsonPath("$.packetRef").value("P1"))
                .andExpect(jsonPath("$.mode").value("BASELINE"))
                .andExpect(jsonPath("$.generationStatus").value("SUCCEEDED"))
                .andExpect(jsonPath("$.candidates.length()").value(1))
                .andExpect(jsonPath("$.candidates[0].statement").value("Valid candidate statement"))
                .andExpect(jsonPath("$.citedEvidence.length()").value(1))
                .andExpect(jsonPath("$.citedEvidence[0].ref").value("E1"))
                .andExpect(jsonPath("$.summary.claimsParsed").value(2))
                .andExpect(jsonPath("$.summary.claimsValid").value(1))
                .andExpect(jsonPath("$.summary.claimsInvalid").value(1))
                .andExpect(jsonPath("$.summary.rejectedByFailureClass.WORDING").value(1))
                .andReturn();

        assertNoLeak(result.getResponse().getContentAsString());
        assertThat(result.getResponse().getContentAsString()).doesNotContain("content-E2-UNCITED");
    }

    @Test
    void adminInheritsAnalyzeAndSucceeds() throws Exception {
        stubSucceeded();
        assertThat(performAs(List.of("TWIN_ADMIN"), bodyJson()).getResponse().getStatus())
                .isEqualTo(200);
    }

    @Test
    void busyMapsTo429WithSafeMessage() throws Exception {
        stubStatus(GenerationStatus.BUSY);
        MvcResult result = performAs(List.of("TWIN_ANALYZE"), bodyJson());
        assertThat(result.getResponse().getStatus()).isEqualTo(429);
        assertThat(result.getResponse().getContentAsString())
                .contains("\"status\":429")
                .contains("Local analysis provider is busy; retry later");
        assertNoLeak(result.getResponse().getContentAsString());
    }

    @Test
    void providerUnavailableMapsTo503() throws Exception {
        stubStatus(GenerationStatus.PROVIDER_UNAVAILABLE);
        MvcResult result = performAs(List.of("TWIN_ANALYZE"), bodyJson());
        assertThat(result.getResponse().getStatus()).isEqualTo(503);
        assertThat(result.getResponse().getContentAsString())
                .contains("Local analysis provider is unavailable");
        assertNoLeak(result.getResponse().getContentAsString());
    }

    @Test
    void deadlineMapsTo504() throws Exception {
        stubStatus(GenerationStatus.DEADLINE_EXCEEDED);
        MvcResult result = performAs(List.of("TWIN_ANALYZE"), bodyJson());
        assertThat(result.getResponse().getStatus()).isEqualTo(504);
        assertThat(result.getResponse().getContentAsString())
                .contains("Local analysis exceeded the time budget");
        assertNoLeak(result.getResponse().getContentAsString());
    }

    @Test
    void parseFailureMapsTo502() throws Exception {
        stubStatus(GenerationStatus.PARSE_FAILED);
        MvcResult result = performAs(List.of("TWIN_ANALYZE"), bodyJson());
        assertThat(result.getResponse().getStatus()).isEqualTo(502);
        assertThat(result.getResponse().getContentAsString())
                .contains("Local analysis returned an invalid or oversized response");
        assertNoLeak(result.getResponse().getContentAsString());
    }

    @Test
    void promptTooLargeMapsTo422() throws Exception {
        stubStatus(GenerationStatus.PROMPT_TOO_LARGE);
        MvcResult result = performAs(List.of("TWIN_ANALYZE"), bodyJson());
        assertThat(result.getResponse().getStatus()).isEqualTo(422);
        assertThat(result.getResponse().getContentAsString())
                .contains("Assembled evidence packet exceeds the local analysis prompt budget");
        assertNoLeak(result.getResponse().getContentAsString());
    }

    @Test
    void invalidBodiesAre400() throws Exception {
        stubSucceeded();
        String emptyRoots = "{\"mode\":\"BASELINE\",\"rootEntityIds\":[]}";
        assertThat(performAs(List.of("TWIN_ANALYZE"), emptyRoots).getResponse().getStatus())
                .isEqualTo(400);

        String badDepth = "{\"mode\":\"BASELINE\",\"rootEntityIds\":[\"" + UUID.randomUUID()
                + "\"],\"maxDepth\":99}";
        MvcResult badDepthResult = performAs(List.of("TWIN_ANALYZE"), badDepth);
        assertThat(badDepthResult.getResponse().getStatus()).isEqualTo(400);
        assertNoLeak(badDepthResult.getResponse().getContentAsString());
        assertThat(badDepthResult.getResponse().getContentAsString())
                .contains("\"status\":400");

        // D54 mode/operations combination rules (never 500): operations are
        // forbidden in BASELINE; revision/audit context requires proposalKey.
        String uuid = UUID.randomUUID().toString();
        String baselineWithOperations = "{\"mode\":\"BASELINE\",\"rootEntityIds\":[\"" + uuid
                + "\"],\"operations\":[{\"type\":\"REMOVE_ENTITY\",\"entity\":\"" + uuid + "\"}]}";
        assertThat(performAs(List.of("TWIN_ANALYZE"), baselineWithOperations)
                        .getResponse().getStatus())
                .isEqualTo(400);

        String revisionWithoutProposal = "{\"mode\":\"BASELINE\",\"rootEntityIds\":[\"" + uuid
                + "\"],\"revisionNumber\":1}";
        assertThat(performAs(List.of("TWIN_ANALYZE"), revisionWithoutProposal)
                        .getResponse().getStatus())
                .isEqualTo(400);

        String auditWithoutProposal = "{\"mode\":\"BASELINE\",\"rootEntityIds\":[\"" + uuid
                + "\"],\"includeAuditEvidence\":true}";
        assertThat(performAs(List.of("TWIN_ANALYZE"), auditWithoutProposal)
                        .getResponse().getStatus())
                .isEqualTo(400);

        String missingMode = "{\"rootEntityIds\":[\"" + uuid + "\"]}";
        assertThat(performAs(List.of("TWIN_ANALYZE"), missingMode).getResponse().getStatus())
                .isEqualTo(400);

        // Empty operations in SIMULATION is valid per EvidencePacketRequest
        // domain semantics (null-proposal simulation): reaches the service
        // (200 with the stubbed generation), never a 500.
        String simulationNoOps = "{\"mode\":\"SIMULATION\",\"rootEntityIds\":[\"" + uuid + "\"]}";
        assertThat(performAs(List.of("TWIN_ANALYZE"), simulationNoOps).getResponse().getStatus())
                .isEqualTo(200);
    }
}
