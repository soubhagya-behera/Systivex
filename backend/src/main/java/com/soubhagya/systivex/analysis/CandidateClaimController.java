package com.soubhagya.systivex.analysis;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Stateless, non-mutating evidence-grounded candidate claims endpoint (D54).
 *
 * <p>Each POST assembles a fresh packet server-side, runs one guarded local
 * generation, and returns only deterministically valid candidates with their
 * cited evidence. Nothing is persisted, no review is recorded, and no
 * acceptance/approval/execution path exists. Authorization is the
 * {@code TWIN_ANALYZE} matcher in {@code SecurityConfig}; failures map to the
 * fixed safe {@code ErrorResponse} payloads via {@code RestExceptionHandler}.
 */
@RestController
@RequestMapping("/api/v1/twin/analysis")
public class CandidateClaimController {

    private final CandidateClaimService service;

    public CandidateClaimController(CandidateClaimService service) {
        this.service = service;
    }

    @PostMapping("/claims")
    public CandidateClaimResponse generateCandidates(
            @Valid @RequestBody CandidateClaimRequest request) {
        return service.generateCandidates(request);
    }
}
