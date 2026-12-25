package com.soubhagya.systivex.proposal.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.soubhagya.systivex.proposal.model.AuditAction;
import com.soubhagya.systivex.proposal.model.ProposalRevision;
import com.soubhagya.systivex.proposal.model.ProposalStatus;
import com.soubhagya.systivex.proposal.repository.ProposalRevisionRepository;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.lang.reflect.Field;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Queue;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;

/**
 * D53 PR 4B sweeper unit tests: mocked repositories, injectable fixed Clock,
 * mock transaction manager, SimpleMeterRegistry. Zero Docker, zero sleeps.
 */
class ProposalExpirySweeperTest {

    private static final Instant NOW = Instant.parse("2026-12-25T00:00:00Z");

    private ProposalRevisionRepository revisions;
    private AuditService audits;
    private PlatformTransactionManager txManager;
    private TransactionStatus txStatus;
    private SimpleMeterRegistry registry;
    private Map<UUID, ProposalRevision> byId;

    static class FixedClock extends Clock {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return NOW;
        }
    }

    @BeforeEach
    void setUp() {
        revisions = mock(ProposalRevisionRepository.class);
        audits = mock(AuditService.class);
        txManager = mock(PlatformTransactionManager.class);
        registry = new SimpleMeterRegistry();
        byId = new HashMap<>();
        txStatus = mock(TransactionStatus.class);
        when(txStatus.isNewTransaction()).thenReturn(true);
        when(txManager.getTransaction(any(TransactionDefinition.class))).thenReturn(txStatus);
        when(revisions.findById(any(UUID.class)))
                .thenAnswer(inv -> Optional.ofNullable(byId.get(inv.getArgument(0))));
    }

    private ProposalExpirySweeper sweeper(int batchSize, int maxBatches) {
        SystivexProposalExpiryProperties properties = new SystivexProposalExpiryProperties();
        properties.setBatchSize(batchSize);
        properties.setMaxBatchesPerRun(maxBatches);
        return new ProposalExpirySweeper(
                properties, revisions, audits, new FixedClock(), txManager, () -> registry);
    }

    private ProposalRevision revision(ProposalStatus status, Instant expiresAt, Instant createdAt) {
        ProposalRevision revision = new ProposalRevision(
                UUID.randomUUID(), 1, status, "title", "[]", "op-hash", "issuer", "subject");
        revision.setAssessmentHash("assessment-hash");
        revision.setExpiresAt(expiresAt);
        setField(revision, "id", UUID.randomUUID());
        setField(revision, "createdAt", createdAt);
        byId.put(revision.getId(), revision);
        return revision;
    }

    private static void setField(Object target, String name, Object value) {
        try {
            Field field = ProposalRevision.class.getDeclaredField(name);
            field.setAccessible(true);
            field.set(target, value);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    private void stubCandidateBatches(List<List<UUID>> batches) {
        Queue<List<UUID>> queue = new ArrayDeque<>(batches);
        when(revisions.findExpiryCandidateIds(any(), any(), any(), any()))
                .thenAnswer(inv -> {
                    List<UUID> next = queue.poll();
                    return next == null ? List.of() : next;
                });
    }

    private double counter(String name) {
        var counter = registry.find(name).counter();
        return counter == null ? 0.0d : counter.count();
    }

    @Test
    void expiresEligibleRevisionsWithSystemActorAndRecordsCounters() {
        ProposalRevision assessed = revision(
                ProposalStatus.ASSESSED, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        ProposalRevision awaiting = revision(
                ProposalStatus.AWAITING_APPROVAL, NOW.minusSeconds(60), NOW.minusSeconds(86400));
        stubCandidateBatches(List.of(List.of(assessed.getId(), awaiting.getId())));

        ProposalExpirySweeper.SweepResult result = sweeper(100, 50).sweepOnce();

        assertThat(result.expiredCount()).isEqualTo(2);
        assertThat(result.conflictCount()).isZero();
        assertThat(result.batchesProcessed()).isEqualTo(1);
        assertThat(result.capped()).isFalse();
        assertThat(assessed.getStatus()).isEqualTo(ProposalStatus.EXPIRED);
        assertThat(awaiting.getStatus()).isEqualTo(ProposalStatus.EXPIRED);
        assertThat(ProposalExpirySweeper.SYSTEM_ACTOR_ISSUER).isEqualTo("urn:systivex:system");
        assertThat(ProposalExpirySweeper.SYSTEM_ACTOR_SUBJECT).isEqualTo("proposal-expiry-sweeper");

        ArgumentCaptor<AuditService.AuditAppend> appends =
                ArgumentCaptor.forClass(AuditService.AuditAppend.class);
        verify(audits, times(2)).append(appends.capture());
        assertThat(appends.getAllValues())
                .allSatisfy(append -> {
                    assertThat(append.actorIssuer()).isEqualTo("urn:systivex:system");
                    assertThat(append.actorSubject()).isEqualTo("proposal-expiry-sweeper");
                    assertThat(append.action()).isEqualTo(AuditAction.EXPIRED);
                });

        assertThat(counter("systivex.proposals.expiry_sweep.runs")).isEqualTo(1.0d);
        assertThat(counter("systivex.proposals.expiry_sweep.expired")).isEqualTo(2.0d);
        assertThat(counter("systivex.proposals.expiry_sweep.conflicts")).isZero();

        ArgumentCaptor<TransactionDefinition> definitions =
                ArgumentCaptor.forClass(TransactionDefinition.class);
        verify(txManager, times(2)).getTransaction(definitions.capture());
        assertThat(definitions.getAllValues())
                .allSatisfy(definition -> assertThat(definition.getPropagationBehavior())
                        .isEqualTo(TransactionDefinition.PROPAGATION_REQUIRES_NEW));
    }

    @Test
    void skipsRevisionsThatTransitionedOrAreNotYetExpiredOnReRead() {
        ProposalRevision transitioned = revision(
                ProposalStatus.APPROVED, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        ProposalRevision notYet = revision(
                ProposalStatus.ASSESSED, NOW.plusSeconds(3600), NOW.minusSeconds(86400));
        ProposalRevision eligible = revision(
                ProposalStatus.ASSESSED, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        UUID missing = UUID.randomUUID();
        stubCandidateBatches(List.of(
                List.of(transitioned.getId(), missing, notYet.getId(), eligible.getId())));

        ProposalExpirySweeper.SweepResult result = sweeper(100, 50).sweepOnce();

        assertThat(result.expiredCount()).isEqualTo(1);
        assertThat(result.conflictCount()).isZero();
        assertThat(transitioned.getStatus()).isEqualTo(ProposalStatus.APPROVED);
        assertThat(notYet.getStatus()).isEqualTo(ProposalStatus.ASSESSED);
        assertThat(eligible.getStatus()).isEqualTo(ProposalStatus.EXPIRED);
        verify(audits, times(1)).append(any());
    }

    @Test
    void conflictOnOneRevisionStillExpiresTheRemainingBatch() {
        ProposalRevision first = revision(
                ProposalStatus.ASSESSED, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        ProposalRevision conflicting = revision(
                ProposalStatus.AWAITING_APPROVAL, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        ProposalRevision third = revision(
                ProposalStatus.ASSESSED, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        doThrow(new ObjectOptimisticLockingFailureException(
                        "stale", conflicting.getId(), null))
                .when(revisions)
                .saveAndFlush(argThat((ProposalRevision rev) ->
                        rev.getId().equals(conflicting.getId())));
        stubCandidateBatches(List.of(
                List.of(first.getId(), conflicting.getId(), third.getId())));

        ProposalExpirySweeper.SweepResult result = sweeper(100, 50).sweepOnce();

        assertThat(result.expiredCount()).isEqualTo(2);
        assertThat(result.conflictCount()).isEqualTo(1);
        // The conflicting REQUIRES_NEW transaction rolled back (the catch is
        // outside TransactionTemplate.execute, which rolls back and rethrows);
        // the two successful ones committed.
        verify(txManager, times(1)).rollback(txStatus);
        verify(txManager, times(2)).commit(txStatus);
        assertThat(first.getStatus()).isEqualTo(ProposalStatus.EXPIRED);
        assertThat(third.getStatus()).isEqualTo(ProposalStatus.EXPIRED);
        verify(audits, times(2)).append(any());
        assertThat(counter("systivex.proposals.expiry_sweep.expired")).isEqualTo(2.0d);
        assertThat(counter("systivex.proposals.expiry_sweep.conflicts")).isEqualTo(1.0d);
    }

    @Test
    void zeroProgressBatchStopsWithoutSpinningOnPersistentConflicts() {
        ProposalRevision one = revision(
                ProposalStatus.ASSESSED, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        ProposalRevision two = revision(
                ProposalStatus.ASSESSED, NOW.minusSeconds(3600), NOW.minusSeconds(86400));
        doThrow(new ObjectOptimisticLockingFailureException("stale", one.getId(), null))
                .when(revisions).saveAndFlush(any());
        // The same stuck first page comes back on every fetch.
        when(revisions.findExpiryCandidateIds(any(), any(), any(), any()))
                .thenReturn(new ArrayList<>(List.of(one.getId(), two.getId())));

        ProposalExpirySweeper.SweepResult result = sweeper(2, 50).sweepOnce();

        assertThat(result.expiredCount()).isZero();
        assertThat(result.conflictCount()).isEqualTo(2);
        assertThat(result.batchesProcessed()).isEqualTo(1);
        assertThat(result.capped()).isFalse();
        verify(revisions, times(1)).findExpiryCandidateIds(any(), any(), any(), any());
    }

    @Test
    void respectsMaxBatchesPerRunCapAndReportsCapped() {
        List<UUID> ids = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            ids.add(revision(ProposalStatus.ASSESSED, NOW.minusSeconds(3600), NOW.minusSeconds(86400))
                    .getId());
        }
        stubCandidateBatches(List.of(
                List.of(ids.get(0), ids.get(1)),
                List.of(ids.get(2), ids.get(3)),
                List.of(ids.get(4))));

        ProposalExpirySweeper.SweepResult result = sweeper(2, 2).sweepOnce();

        assertThat(result.expiredCount()).isEqualTo(4);
        assertThat(result.batchesProcessed()).isEqualTo(2);
        assertThat(result.capped()).isTrue();
        assertThat(byId.get(ids.get(4)).getStatus()).isEqualTo(ProposalStatus.ASSESSED);
    }
}
