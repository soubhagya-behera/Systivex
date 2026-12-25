package com.soubhagya.systivex.analysis;

import com.soubhagya.systivex.evidence.EvidenceLimits;
import com.soubhagya.systivex.evidence.EvidenceMode;
import com.soubhagya.systivex.evidence.EvidencePacketRequest;
import com.soubhagya.systivex.intelligence.SimulationOperation;
import com.soubhagya.systivex.twin.model.SystemEntityType;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Transport DTO for {@code POST /api/v1/twin/analysis/claims} (D54).
 *
 * <p>Mirrors the domain {@link EvidencePacketRequest} validation semantics
 * (roots 1-10, depth 1-10 default 6, entity-type includeTypes, operations
 * only outside BASELINE) so invalid combinations fail 400 before any packet
 * is assembled. Callers supply analysis parameters only: there is no field
 * for a caller-built evidence packet, evidence reference, provider URL,
 * model name, or digest, and none can be injected.
 */
public record CandidateClaimRequest(
        @NotNull EvidenceMode mode,
        @NotEmpty @Size(min = 1, max = 10) List<@NotNull UUID> rootEntityIds,
        @Min(1) @Max(10) Integer maxDepth,
        Set<SystemEntityType> includeTypes,
        @Size(max = 100) List<SimulationOperation> operations,
        UUID proposalKey,
        @Positive Integer revisionNumber,
        Boolean includeAuditEvidence) {

    /** Maps this transport DTO to the domain packet request (domain re-validates). */
    EvidencePacketRequest toPacketRequest() {
        List<String> roots = rootEntityIds == null
                ? List.of()
                : rootEntityIds.stream().map(UUID::toString).toList();
        List<String> types = includeTypes == null
                ? List.of()
                : includeTypes.stream().map(SystemEntityType::name).sorted().toList();
        return new EvidencePacketRequest(
                mode,
                roots,
                maxDepth == null ? EvidenceLimits.DEFAULT_DEPTH : maxDepth,
                types,
                operations == null ? List.of() : operations,
                proposalKey,
                revisionNumber,
                includeAuditEvidence != null && includeAuditEvidence);
    }
}
