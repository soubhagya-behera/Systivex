package com.soubhagya.systivex.proposal.service;

import com.soubhagya.systivex.intelligence.ProposalConflictException;
import com.soubhagya.systivex.proposal.model.ProposalRevision;
import com.soubhagya.systivex.proposal.model.ProposalStatus;
import com.soubhagya.systivex.proposal.repository.ProposalRevisionRepository;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Clock;
import java.time.Instant;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Batched scheduled proposal-expiry sweeper (D53 PR 4B).
 *
 * <p>Mirrors the lazy-expiry rule in {@link ProposalExpiry} exactly: only
 * {@code ASSESSED} and {@code AWAITING_APPROVAL} revisions expire (the two
 * statuses the lazy paths in submit/decide can reach expiry from —
 * {@code DRAFT} carries no {@code expires_at} and never expires), and only
 * when {@code effectiveExpiry(rev) = min(expires_at, created_at + 30d)} has
 * passed. Each revision is expired in its own {@code REQUIRES_NEW}
 * transaction via {@link ProposalExpiry#markExpired} under the explicit
 * system actor, so one conflicting row never aborts a batch and a crashed
 * run never leaves half-applied expiries. A {@code seenIds} guard plus a
 * zero-progress break make infinite re-fetching of stuck rows impossible
 * within a run; the {@code maxBatchesPerRun} cap bounds every run.
 */
@Service
public class ProposalExpirySweeper {

    public static final String SYSTEM_ACTOR_ISSUER = "urn:systivex:system";
    public static final String SYSTEM_ACTOR_SUBJECT = "proposal-expiry-sweeper";

    static final Set<ProposalStatus> EXPIRABLE_STATUSES =
            EnumSet.of(ProposalStatus.ASSESSED, ProposalStatus.AWAITING_APPROVAL);

    private static final Logger log = LoggerFactory.getLogger(ProposalExpirySweeper.class);

    /** Bounded outcome of one sweep run. */
    public record SweepResult(
            long expiredCount, long conflictCount, int batchesProcessed, boolean capped) {}

    private enum Outcome {
        EXPIRED,
        SKIPPED,
        CONFLICT
    }

    private final SystivexProposalExpiryProperties properties;
    private final ProposalRevisionRepository revisions;
    private final AuditService audits;
    private final Clock clock;
    private final TransactionTemplate transactions;
    private final Supplier<MeterRegistry> meterRegistrySupplier;

    @Autowired
    public ProposalExpirySweeper(
            SystivexProposalExpiryProperties properties,
            ProposalRevisionRepository revisions,
            AuditService audits,
            Clock clock,
            PlatformTransactionManager transactionManager,
            ObjectProvider<MeterRegistry> meterRegistry) {
        this(properties, revisions, audits, clock, transactionManager,
                meterRegistry == null ? null : meterRegistry::getIfAvailable);
    }

    ProposalExpirySweeper(
            SystivexProposalExpiryProperties properties,
            ProposalRevisionRepository revisions,
            AuditService audits,
            Clock clock,
            PlatformTransactionManager transactionManager,
            Supplier<MeterRegistry> meterRegistrySupplier) {
        this.properties = properties;
        this.revisions = revisions;
        this.audits = audits;
        this.clock = clock == null ? Clock.systemUTC() : clock;
        this.transactions = new TransactionTemplate(transactionManager);
        this.transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.meterRegistrySupplier =
                meterRegistrySupplier == null ? () -> null : meterRegistrySupplier;
    }

    @Scheduled(fixedDelayString = "${systivex.proposals.expiry-sweep.fixed-delay-ms:60000}")
    public void scheduledSweep() {
        sweepOnce();
    }

    /**
     * One bounded sweep: up to {@code maxBatchesPerRun} batches of
     * {@code batchSize} candidates. Public so explicit tests (and only they)
     * can drive it when scheduling is disabled.
     */
    public SweepResult sweepOnce() {
        increment("systivex.proposals.expiry_sweep.runs", 1L);
        Instant now = Instant.now(clock);
        Instant hardCutoff = now.minus(ProposalExpiry.HARD_MAX_TTL);
        long expired = 0;
        long conflicts = 0;
        int batches = 0;
        boolean capped = false;
        Set<UUID> seenIds = new HashSet<>();

        for (int batch = 0; batch < properties.getMaxBatchesPerRun(); batch++) {
            List<UUID> fresh = fetchFreshIds(now, hardCutoff, seenIds);
            if (fresh.isEmpty()) {
                break;
            }
            batches++;
            long expiredBefore = expired;
            for (UUID id : fresh) {
                seenIds.add(id);
                Outcome outcome = expireOne(id, now);
                if (outcome == Outcome.EXPIRED) {
                    expired++;
                    increment("systivex.proposals.expiry_sweep.expired", 1L);
                } else if (outcome == Outcome.CONFLICT) {
                    conflicts++;
                    increment("systivex.proposals.expiry_sweep.conflicts", 1L);
                }
            }
            if (expired == expiredBefore) {
                // Zero progress (all conflicts/skips): stop rather than spin
                // re-fetching the same stuck rows for the rest of the cap.
                log.debug("proposal expiry sweep made no progress in batch {}; stopping early", batches);
                break;
            }
            if (batch == properties.getMaxBatchesPerRun() - 1) {
                capped = hasUnseenCandidates(now, hardCutoff, seenIds);
            }
        }
        return new SweepResult(expired, conflicts, batches, capped);
    }

    private List<UUID> fetchFreshIds(Instant now, Instant hardCutoff, Set<UUID> seenIds) {
        List<UUID> candidates = revisions.findExpiryCandidateIds(
                EXPIRABLE_STATUSES, now, hardCutoff, PageRequest.of(0, properties.getBatchSize()));
        return candidates.stream().filter(id -> !seenIds.contains(id)).toList();
    }

    private boolean hasUnseenCandidates(Instant now, Instant hardCutoff, Set<UUID> seenIds) {
        List<UUID> candidates = revisions.findExpiryCandidateIds(
                EXPIRABLE_STATUSES, now, hardCutoff, PageRequest.of(0, properties.getBatchSize()));
        return candidates.stream().anyMatch(id -> !seenIds.contains(id));
    }

    private Outcome expireOne(UUID id, Instant now) {
        try {
            Outcome outcome = transactions.execute(status -> {
                var found = revisions.findById(id);
                if (found.isEmpty()) {
                    return Outcome.SKIPPED;
                }
                ProposalRevision revision = found.get();
                if (!EXPIRABLE_STATUSES.contains(revision.getStatus())) {
                    return Outcome.SKIPPED;
                }
                Instant effective = effectiveExpiryOrNull(revision);
                if (effective == null || effective.isAfter(now)) {
                    return Outcome.SKIPPED;
                }
                ProposalExpiry.markExpired(
                        revisions, audits, revision, SYSTEM_ACTOR_ISSUER, SYSTEM_ACTOR_SUBJECT);
                return Outcome.EXPIRED;
            });
            return outcome == null ? Outcome.SKIPPED : outcome;
        } catch (ProposalConflictException e) {
            // markExpired converts ConcurrencyFailureException (which includes
            // ObjectOptimisticLockingFailureException) into this conflict.
            logConflict(id, e);
            return Outcome.CONFLICT;
        } catch (ConcurrencyFailureException e) {
            logConflict(id, e);
            return Outcome.CONFLICT;
        }
    }

    /**
     * {@link ProposalExpiry#effectiveExpiry} assumes assessed evidence
     * (non-null {@code expires_at}/{@code created_at}); persisted rows always
     * have both, but be null-safe so a malformed row is skipped, never
     * crashes the sweep.
     */
    private static Instant effectiveExpiryOrNull(ProposalRevision revision) {
        if (revision.getExpiresAt() != null && revision.getCreatedAt() != null) {
            return ProposalExpiry.effectiveExpiry(revision);
        }
        if (revision.getExpiresAt() != null) {
            return revision.getExpiresAt();
        }
        if (revision.getCreatedAt() != null) {
            return revision.getCreatedAt().plus(ProposalExpiry.HARD_MAX_TTL);
        }
        return null;
    }

    private void logConflict(UUID revisionId, RuntimeException e) {
        // Safe fields only: row id and exception type — never actors, tokens,
        // bodies, or proposal content.
        log.warn("proposal expiry sweep conflict for revision {} ({})",
                revisionId, e.getClass().getSimpleName());
    }

    private void increment(String name, long amount) {
        MeterRegistry registry = meterRegistrySupplier.get();
        if (registry != null) {
            registry.counter(name).increment((double) amount);
        }
    }
}
