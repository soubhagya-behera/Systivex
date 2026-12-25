package com.soubhagya.systivex.proposal.repository;

import com.soubhagya.systivex.proposal.model.ProposalRevision;
import com.soubhagya.systivex.proposal.model.ProposalStatus;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ProposalRevisionRepository extends JpaRepository<ProposalRevision, UUID> {

    List<ProposalRevision> findByProposalKeyOrderByRevisionNumberAsc(UUID proposalKey);

    Optional<ProposalRevision> findByProposalKeyAndRevisionNumber(UUID proposalKey, int revisionNumber);

    /**
     * Latest revision per proposal, newest first. Later slices reuse this
     * for amendment and decision guards.
     */
    @Query(
            value =
                    "select r from ProposalRevision r where r.revisionNumber = "
                            + "(select max(r2.revisionNumber) from ProposalRevision r2 "
                            + "where r2.proposalKey = r.proposalKey) order by r.createdAt desc",
            countQuery =
                    "select count(distinct r.proposalKey) from ProposalRevision r")
    Page<ProposalRevision> findLatestRevisions(Pageable pageable);

    /**
     * Latest revision for one proposal key, newest first, bounded to one row.
     * Used by evidence assembly and other read-only latest-revision callers.
     */
    Optional<ProposalRevision> findFirstByProposalKeyOrderByRevisionNumberDesc(UUID proposalKey);

    /**
     * Bounded expiry-sweep candidates (D53 PR 4B): revisions in an expirable
     * status whose stored expiry has passed ({@code expiresAt <= now}) or
     * whose hard maximum has passed ({@code createdAt <= hardCutoff}, i.e.
     * created at least {@code ProposalExpiry.HARD_MAX_TTL} ago) — together
     * exactly the pre-filter for {@code effectiveExpiry(rev) <= now}.
     * Deterministic order; callers pass {@code PageRequest.of(0, batchSize)}.
     * The sweeper re-checks status and effective expiry per row inside its
     * own transaction before expiring anything.
     */
    @Query(
            "select r.id from ProposalRevision r where r.status in :statuses"
                    + " and (r.expiresAt <= :now or r.createdAt <= :hardCutoff)"
                    + " order by r.expiresAt asc, r.createdAt asc, r.id asc")
    List<UUID> findExpiryCandidateIds(
            @Param("statuses") Collection<ProposalStatus> statuses,
            @Param("now") Instant now,
            @Param("hardCutoff") Instant hardCutoff,
            Pageable pageable);
}
