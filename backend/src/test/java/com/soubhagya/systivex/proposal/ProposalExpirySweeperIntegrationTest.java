package com.soubhagya.systivex.proposal;

import static org.assertj.core.api.Assertions.assertThat;

import com.soubhagya.systivex.proposal.model.ProposalRevision;
import com.soubhagya.systivex.proposal.model.ProposalStatus;
import com.soubhagya.systivex.proposal.repository.ProposalRevisionRepository;
import com.soubhagya.systivex.proposal.service.AuditService;
import com.soubhagya.systivex.proposal.service.AuditVerification;
import com.soubhagya.systivex.proposal.service.ProposalExpirySweeper;
import com.soubhagya.systivex.twin.AbstractPostgresIntegrationTest;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * D53 PR 4B: the real JPA candidate query and REQUIRES_NEW expiry commit
 * against PostgreSQL. Scheduling is disabled in the shared test context
 * (see AbstractPostgresIntegrationTest); the sweeper is driven explicitly.
 * Runs in GitHub Backend CI with Testcontainers.
 */
@SpringBootTest
class ProposalExpirySweeperIntegrationTest extends AbstractPostgresIntegrationTest {

    @Autowired private ProposalExpirySweeper sweeper;
    @Autowired private ProposalRevisionRepository revisions;
    @Autowired private AuditService audits;
    @Autowired private JdbcTemplate jdbc;

    @BeforeEach
    void reset() {
        resetGovernance();
    }

    @AfterEach
    void clean() {
        resetGovernance();
    }

    private void resetGovernance() {
        jdbc.update("DELETE FROM audit_event");
        jdbc.update("DELETE FROM proposal_revision");
        jdbc.update("UPDATE audit_chain_head SET last_seq = 0, last_hash = 'GENESIS'");
    }

    private ProposalRevision insert(ProposalStatus status, Instant expiresAt) {
        ProposalRevision revision = new ProposalRevision(
                UUID.randomUUID(), 1, status, "Sweep fixture", "[]",
                "operations-hash", "https://issuer.example", "proposer-1");
        revision.setAssessmentHash("assessment-hash");
        revision.setExpiresAt(expiresAt);
        return revisions.save(revision);
    }

    @Test
    void sweepExpiresDueRevisionsWithSystemActorAndKeepsChainVerifiable() {
        ProposalRevision due = insert(
                ProposalStatus.ASSESSED, Instant.now().minusSeconds(3600));
        ProposalRevision future = insert(
                ProposalStatus.ASSESSED, Instant.now().plusSeconds(3600));
        // DRAFT never expires, even past the 30-day hard maximum (inserted
        // directly because @PrePersist owns created_at via the entity API).
        UUID draftId = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO proposal_revision (id, proposal_key, revision_number, status,"
                        + " title, operations, operations_hash, proposer_issuer,"
                        + " proposer_subject, expires_at, created_at, updated_at, jpa_version)"
                        + " VALUES (?, ?, 1, 'DRAFT', 'Old draft', '[]', 'op-hash',"
                        + " 'https://issuer.example', 'proposer-1', NULL,"
                        + " now() - interval '31 days', now(), 0)",
                draftId, UUID.randomUUID());

        ProposalExpirySweeper.SweepResult result = sweeper.sweepOnce();

        assertThat(result.expiredCount()).isEqualTo(1);
        assertThat(result.conflictCount()).isZero();
        assertThat(revisions.findById(due.getId()).orElseThrow().getStatus())
                .isEqualTo(ProposalStatus.EXPIRED);
        assertThat(revisions.findById(future.getId()).orElseThrow().getStatus())
                .isEqualTo(ProposalStatus.ASSESSED);
        assertThat(jdbc.queryForObject(
                        "SELECT status FROM proposal_revision WHERE id = ?::uuid",
                        String.class, draftId))
                .isEqualTo("DRAFT");

        assertThat(jdbc.queryForObject(
                        "SELECT count(*) FROM audit_event WHERE proposal_key = ?::uuid"
                                + " AND action = 'EXPIRED' AND actor_issuer = ?"
                                + " AND actor_subject = ?",
                        Integer.class,
                        due.getProposalKey(),
                        ProposalExpirySweeper.SYSTEM_ACTOR_ISSUER,
                        ProposalExpirySweeper.SYSTEM_ACTOR_SUBJECT))
                .isEqualTo(1);
        assertThat(audits.verify().status()).isEqualTo(AuditVerification.OK);

        assertThat(sweeper.sweepOnce().expiredCount()).isZero();
    }
}
