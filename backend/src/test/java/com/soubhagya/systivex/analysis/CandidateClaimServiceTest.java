package com.soubhagya.systivex.analysis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.soubhagya.systivex.evidence.ClaimFailure;
import com.soubhagya.systivex.evidence.ClaimValidationResult;
import com.soubhagya.systivex.evidence.EvidenceCategory;
import com.soubhagya.systivex.evidence.EvidenceClaim;
import com.soubhagya.systivex.evidence.EvidenceItem;
import com.soubhagya.systivex.evidence.EvidenceMode;
import com.soubhagya.systivex.evidence.EvidenceOmission;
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
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;

/**
 * D54 PR 5A service contract: default-off disabled path, valid-only
 * projection with deduplicated cited evidence and failure-class tallies, and
 * exact safe exception mapping for every non-success generation status.
 * Zero Docker, zero provider contact.
 */
class CandidateClaimServiceTest {

    private static final String REJECTED_SECRET = "REJECTED-SECRET-STATEMENT-TEXT";

    private EvidencePacketAssembler assembler;
    @SuppressWarnings("rawtypes")
    private ObjectProvider provider;
    private EvidenceGenerationService generationService;
    private CandidateClaimService service;
    private EvidencePacket packet;
    private CandidateClaimRequest request;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        assembler = mock(EvidencePacketAssembler.class);
        provider = mock(ObjectProvider.class);
        generationService = mock(EvidenceGenerationService.class);
        service = new CandidateClaimService(assembler, provider);
        packet = packet();
        request = new CandidateClaimRequest(
                EvidenceMode.BASELINE,
                List.of(UUID.randomUUID()),
                null,
                Set.of(),
                List.of(),
                null,
                null,
                false);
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
                List.of("limitation-" + ref),
                EvidenceQualification.CURRENT,
                EvidenceSourceStatus.AVAILABLE,
                1,
                0);
    }

    private static EvidencePacket packet() {
        return new EvidencePacket(
                EvidenceReference.packet(1),
                EvidenceMode.BASELINE,
                List.of(item("E1", "content-E1"), item("E2", "content-E2-UNCITED"), item("E3", "content-E3")),
                EvidencePacket.EvidencePacketLimits.defaults(),
                List.of(new EvidenceOmission(
                        "change.simulation", "Not applicable.", EvidenceSourceStatus.OMITTED)));
    }

    private static EvidenceClaim claim(String statement, String... refs) {
        return new EvidenceClaim(
                statement,
                EvidenceCategory.OBSERVED_FACT,
                List.of(refs).stream().map(EvidenceReference::new).toList(),
                EvidenceQualification.CURRENT,
                List.of(),
                EvidenceReference.packet(1),
                EvidenceMode.BASELINE);
    }

    private GenerationResult generationResult(GenerationStatus status, List<GeneratedClaimResult> claims) {
        long valid = claims.stream().filter(c -> c.validationResult().valid()).count();
        return new GenerationResult(
                EvidenceReference.packet(1), EvidenceMode.BASELINE, status, claims,
                claims.size(), (int) valid, claims.size() - (int) valid);
    }

    @Test
    void disabledProviderThrows503WithoutAssemblingOrCallingProvider() {
        when(provider.getIfAvailable()).thenReturn(null);

        assertThatThrownBy(() -> service.generateCandidates(request))
                .isInstanceOf(CandidateAnalysisDisabledException.class)
                .satisfies(ex -> assertThat(((CandidateAnalysisDisabledException) ex).httpStatus())
                        .isEqualTo(HttpStatus.SERVICE_UNAVAILABLE))
                .hasMessage("Local evidence-grounded analysis is disabled in this environment");
        verifyNoInteractions(assembler);
    }

    @Test
    void succeededReturnsOnlyValidClaimsAndOnlyCitedDeduplicatedEvidence() {
        when(provider.getIfAvailable()).thenReturn(generationService);
        when(assembler.assemble(any())).thenReturn(packet);
        when(generationService.generate(any())).thenReturn(generationResult(
                GenerationStatus.SUCCEEDED,
                List.of(
                        new GeneratedClaimResult(
                                claim("Valid one", "E1", "E3"),
                                ClaimValidationResult.valid(EvidenceQualification.CURRENT)),
                        new GeneratedClaimResult(
                                claim("Valid two", "E1"),
                                ClaimValidationResult.valid(EvidenceQualification.CURRENT)),
                        new GeneratedClaimResult(
                                claim(REJECTED_SECRET, "E2"),
                                ClaimValidationResult.invalid(
                                        ClaimFailure.QUALIFICATION, "detail", EvidenceQualification.STALE)),
                        new GeneratedClaimResult(
                                claim(REJECTED_SECRET + "-2", "E2"),
                                ClaimValidationResult.invalid(
                                        ClaimFailure.WORDING, "detail", EvidenceQualification.CURRENT)))));

        CandidateClaimResponse response = service.generateCandidates(request);

        assertThat(response.advisory()).isTrue();
        assertThat(response.humanReviewRequired()).isTrue();
        assertThat(response.nonEntailmentNotice()).isNotBlank();
        assertThat(response.packetRef()).isEqualTo("P1");
        assertThat(response.mode()).isEqualTo(EvidenceMode.BASELINE);
        assertThat(response.generationStatus()).isEqualTo(GenerationStatus.SUCCEEDED);

        assertThat(response.candidates()).extracting(CandidateClaimResponse.Candidate::statement)
                .containsExactly("Valid one", "Valid two");
        assertThat(response.citedEvidence())
                .extracting(CandidateClaimResponse.CitedEvidence::ref)
                .containsExactly("E1", "E3");
        assertThat(response.citedEvidence().get(0).content()).isEqualTo("content-E1");
        assertThat(response.citedEvidence().get(0).sourceFamily()).isEqualTo("twin.entity");

        assertThat(response.summary().claimsParsed()).isEqualTo(4);
        assertThat(response.summary().claimsValid()).isEqualTo(2);
        assertThat(response.summary().claimsInvalid()).isEqualTo(2);
        assertThat(response.summary().rejectedByFailureClass())
                .isEqualTo(Map.of("QUALIFICATION", 1, "WORDING", 1));

        assertThat(response.packetSummary().totalItems()).isEqualTo(3);
        assertThat(response.packetSummary().omissionCount()).isEqualTo(1);
        assertThat(response.packetSummary().truncated()).isFalse();
        assertThat(response.packetSummary().omissions())
                .extracting(CandidateClaimResponse.Omission::sourceFamily)
                .containsExactly("change.simulation");

        // Zero leakage of rejected text anywhere in the projected response.
        assertThat(response.toString()).doesNotContain(REJECTED_SECRET);
        assertThat(response.toString()).doesNotContain("11434");
        assertThat(response.toString()).doesNotContain("sha256:");
    }

    @Test
    void nonSuccessStatusesMapToExactSafeExceptions() {
        when(provider.getIfAvailable()).thenReturn(generationService);
        when(assembler.assemble(any())).thenReturn(packet);

        assertMapping(GenerationStatus.BUSY,
                CandidateAnalysisBusyException.class, HttpStatus.TOO_MANY_REQUESTS,
                "Local analysis provider is busy; retry later");
        assertMapping(GenerationStatus.PROVIDER_UNAVAILABLE,
                CandidateAnalysisUnavailableException.class, HttpStatus.SERVICE_UNAVAILABLE,
                "Local analysis provider is unavailable");
        assertMapping(GenerationStatus.DEADLINE_EXCEEDED,
                CandidateAnalysisDeadlineExceededException.class, HttpStatus.GATEWAY_TIMEOUT,
                "Local analysis exceeded the time budget");
        assertMapping(GenerationStatus.PROMPT_TOO_LARGE,
                CandidateAnalysisPromptTooLargeException.class, HttpStatus.UNPROCESSABLE_ENTITY,
                "Assembled evidence packet exceeds the local analysis prompt budget");
        assertMapping(GenerationStatus.RESPONSE_TOO_LARGE,
                CandidateAnalysisBadResponseException.class, HttpStatus.BAD_GATEWAY,
                "Local analysis returned an invalid or oversized response");
        assertMapping(GenerationStatus.PARSE_FAILED,
                CandidateAnalysisBadResponseException.class, HttpStatus.BAD_GATEWAY,
                "Local analysis returned an invalid or oversized response");
        assertMapping(GenerationStatus.NO_OUTPUT,
                CandidateAnalysisBadResponseException.class, HttpStatus.BAD_GATEWAY,
                "Local analysis returned an invalid or oversized response");
        assertMapping(GenerationStatus.INVALID_PACKET,
                CandidateAnalysisInvalidPacketException.class, HttpStatus.UNPROCESSABLE_ENTITY,
                "Assembled evidence packet could not be prepared for local analysis");
    }

    private void assertMapping(
            GenerationStatus status,
            Class<? extends CandidateAnalysisException> expectedType,
            HttpStatus expectedStatus,
            String expectedMessage) {
        when(generationService.generate(any()))
                .thenReturn(new GenerationResult(
                        EvidenceReference.packet(1), EvidenceMode.BASELINE, status,
                        List.of(), 0, 0, 0));
        assertThatThrownBy(() -> service.generateCandidates(request))
                .isInstanceOf(expectedType)
                .satisfies(ex -> {
                    assertThat(((CandidateAnalysisException) ex).httpStatus())
                            .isEqualTo(expectedStatus);
                    assertThat(ex.getMessage()).isEqualTo(expectedMessage);
                    assertThat(ex.getMessage()).doesNotContain("11434", "ollama", "sha256:");
                });
    }
}
