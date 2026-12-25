package com.soubhagya.systivex.analysis;

import com.soubhagya.systivex.evidence.EvidenceCategory;
import com.soubhagya.systivex.evidence.EvidenceMode;
import com.soubhagya.systivex.evidence.EvidenceQualification;
import com.soubhagya.systivex.evidence.EvidenceSourceStatus;
import com.soubhagya.systivex.generation.GenerationStatus;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Bounded response for {@code POST /api/v1/twin/analysis/claims} (D54).
 *
 * <p>Only deterministically valid candidates are returned; rejected claim
 * statements never appear (only counts by failure class in {@link Summary}).
 * Only deduplicated evidence actually cited by a returned valid candidate is
 * projected. No provider URL, model name, digest, prompt, or raw model
 * output can appear: every field is either a fixed constant, a
 * generation-status enum, a packet count/provenance field, or text that
 * already passed deterministic validation.
 */
public record CandidateClaimResponse(
        boolean advisory,
        boolean humanReviewRequired,
        String nonEntailmentNotice,
        String packetRef,
        EvidenceMode mode,
        GenerationStatus generationStatus,
        PacketSummary packetSummary,
        List<Candidate> candidates,
        List<CitedEvidence> citedEvidence,
        Summary summary) {

    public static final String NON_ENTAILMENT_NOTICE =
            "These candidates are machine-generated and untrusted. Deterministic "
                    + "validation checks structure, provenance, category, qualification, "
                    + "limitation inheritance, and wording only; it does not establish "
                    + "that the cited evidence is true, supports the statement, or "
                    + "approves anything for execution. Human review is required.";

    /** One deterministically valid candidate claim. */
    public record Candidate(
            String statement,
            EvidenceCategory category,
            List<String> evidenceReferences,
            EvidenceQualification qualification,
            List<String> limitations) {}

    /** Projection of one cited {@code EvidenceItem}; content is the item's already-allowlisted adapter payload. */
    public record CitedEvidence(
            String ref,
            EvidenceCategory category,
            String sourceFamily,
            String scope,
            String sourceVersion,
            List<Timestamp> timestamps,
            EvidenceQualification qualification,
            EvidenceSourceStatus status,
            List<String> limitations,
            int includedCount,
            int omittedCount,
            Object content) {}

    public record Timestamp(String name, Instant value) {}

    public record PacketSummary(
            int totalItems,
            int omissionCount,
            boolean truncated,
            List<Omission> omissions) {}

    public record Omission(String sourceFamily, EvidenceSourceStatus status, String reason) {}

    public record Summary(
            int claimsParsed,
            int claimsValid,
            int claimsInvalid,
            Map<String, Integer> rejectedByFailureClass) {}
}
