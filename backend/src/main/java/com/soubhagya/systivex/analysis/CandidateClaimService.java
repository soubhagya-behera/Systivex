package com.soubhagya.systivex.analysis;

import com.soubhagya.systivex.evidence.EvidenceItem;
import com.soubhagya.systivex.evidence.EvidencePacket;
import com.soubhagya.systivex.evidence.EvidencePacketAssembler;
import com.soubhagya.systivex.generation.EvidenceGenerationService;
import com.soubhagya.systivex.generation.GeneratedClaimResult;
import com.soubhagya.systivex.generation.GenerationResult;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * Guarded evidence-grounded candidate generation (D54 PR 5A).
 *
 * <p>Always present as a bean, even with the local provider disabled: the
 * generation service is resolved through {@link ObjectProvider} per call, so
 * the application boots normally with {@code systivex.local.enabled=false}
 * (the default) and this endpoint then answers the fixed safe 503 without
 * assembling a packet or invoking any provider. When a generation service
 * exists, the packet is assembled solely by {@link EvidencePacketAssembler}
 * (caller packets are never accepted) and generation runs through the
 * existing {@link EvidenceGenerationService} unchanged.
 *
 * <p>Only deterministically valid claims are projected; rejected statements
 * are counted by failure class and never returned. Only evidence cited by a
 * returned valid claim is projected, deduplicated by packet-local reference.
 */
@Service
public class CandidateClaimService {

    private final EvidencePacketAssembler assembler;
    private final ObjectProvider<EvidenceGenerationService> generationServiceProvider;

    public CandidateClaimService(
            EvidencePacketAssembler assembler,
            ObjectProvider<EvidenceGenerationService> generationServiceProvider) {
        this.assembler = assembler;
        this.generationServiceProvider = generationServiceProvider;
    }

    public CandidateClaimResponse generateCandidates(CandidateClaimRequest request) {
        EvidenceGenerationService generationService = generationServiceProvider.getIfAvailable();
        if (generationService == null) {
            throw new CandidateAnalysisDisabledException();
        }
        EvidencePacket packet = assembler.assemble(request.toPacketRequest());
        GenerationResult result = generationService.generate(packet);
        return switch (result.status()) {
            case SUCCEEDED -> toResponse(packet, result);
            case BUSY -> throw new CandidateAnalysisBusyException();
            case PROVIDER_UNAVAILABLE -> throw new CandidateAnalysisUnavailableException();
            case DEADLINE_EXCEEDED -> throw new CandidateAnalysisDeadlineExceededException();
            case PROMPT_TOO_LARGE -> throw new CandidateAnalysisPromptTooLargeException();
            case RESPONSE_TOO_LARGE, PARSE_FAILED, NO_OUTPUT ->
                    throw new CandidateAnalysisBadResponseException();
            case INVALID_PACKET -> throw new CandidateAnalysisInvalidPacketException();
        };
    }

    private CandidateClaimResponse toResponse(EvidencePacket packet, GenerationResult result) {
        List<GeneratedClaimResult> valid = new ArrayList<>();
        Map<String, Integer> rejectedByFailureClass = new TreeMap<>();
        for (GeneratedClaimResult candidate : result.claims()) {
            if (candidate.validationResult().valid()) {
                valid.add(candidate);
            } else {
                rejectedByFailureClass.merge(
                        candidate.validationResult().failure().name(), 1, Integer::sum);
            }
        }

        List<CandidateClaimResponse.Candidate> candidates = valid.stream()
                .map(this::toCandidate)
                .toList();

        LinkedHashSet<String> citedRefs = new LinkedHashSet<>();
        for (GeneratedClaimResult candidate : valid) {
            candidate.claim().evidenceReferences().forEach(ref -> citedRefs.add(ref.value()));
        }
        Map<String, EvidenceItem<?>> citedByRef = new LinkedHashMap<>();
        for (EvidenceItem<?> item : packet.items()) {
            if (citedRefs.contains(item.ref().value())) {
                citedByRef.putIfAbsent(item.ref().value(), item);
            }
        }
        List<CandidateClaimResponse.CitedEvidence> citedEvidence =
                citedByRef.values().stream().map(this::toCitedEvidence).toList();

        boolean truncated = packet.items().stream()
                .anyMatch(item -> item.status() == com.soubhagya.systivex.evidence.EvidenceSourceStatus.TRUNCATED
                        || item.omittedCount() > 0);
        CandidateClaimResponse.PacketSummary packetSummary = new CandidateClaimResponse.PacketSummary(
                packet.items().size(),
                packet.omissions().size(),
                truncated,
                packet.omissions().stream()
                        .map(omission -> new CandidateClaimResponse.Omission(
                                omission.source(), omission.status(), omission.reason()))
                        .toList());

        return new CandidateClaimResponse(
                true,
                true,
                CandidateClaimResponse.NON_ENTAILMENT_NOTICE,
                packet.packetRef().value(),
                packet.mode(),
                result.status(),
                packetSummary,
                candidates,
                citedEvidence,
                new CandidateClaimResponse.Summary(
                        result.claimsParsed(),
                        result.claimsValid(),
                        result.claimsInvalid(),
                        Map.copyOf(rejectedByFailureClass)));
    }

    private CandidateClaimResponse.Candidate toCandidate(GeneratedClaimResult candidate) {
        var claim = candidate.claim();
        var computed = candidate.validationResult().computedQualification();
        return new CandidateClaimResponse.Candidate(
                claim.statement(),
                claim.category(),
                claim.evidenceReferences().stream()
                        .map(com.soubhagya.systivex.evidence.EvidenceReference::value)
                        .toList(),
                computed != null ? computed : claim.qualification(),
                claim.limitations());
    }

    private CandidateClaimResponse.CitedEvidence toCitedEvidence(EvidenceItem<?> item) {
        return new CandidateClaimResponse.CitedEvidence(
                item.ref().value(),
                item.category(),
                item.source(),
                item.scope(),
                item.sourceVersion(),
                item.timestamps().stream()
                        .map(ts -> new CandidateClaimResponse.Timestamp(ts.name(), ts.value()))
                        .toList(),
                item.qualification(),
                item.status(),
                item.limitations(),
                item.includedCount(),
                item.omittedCount(),
                item.content());
    }
}
