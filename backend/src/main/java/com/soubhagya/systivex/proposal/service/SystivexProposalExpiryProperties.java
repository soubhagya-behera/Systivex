package com.soubhagya.systivex.proposal.service;

import jakarta.annotation.PostConstruct;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Scheduled proposal-expiry sweep bounds (D53 PR 4B) bound from
 * {@code systivex.proposals.expiry-sweep.*}. Registered unconditionally by
 * {@code ProposalExpiryPropertiesConfig}; only the scheduling itself is
 * conditional on {@code enabled}. Validation is fail-closed at startup.
 */
@Validated
@ConfigurationProperties("systivex.proposals.expiry-sweep")
public class SystivexProposalExpiryProperties {

    private boolean enabled = true;
    private long fixedDelayMs = 60_000L;
    private int batchSize = 100;
    private int maxBatchesPerRun = 50;

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public long getFixedDelayMs() {
        return fixedDelayMs;
    }

    public void setFixedDelayMs(long fixedDelayMs) {
        this.fixedDelayMs = fixedDelayMs;
    }

    public int getBatchSize() {
        return batchSize;
    }

    public void setBatchSize(int batchSize) {
        this.batchSize = batchSize;
    }

    public int getMaxBatchesPerRun() {
        return maxBatchesPerRun;
    }

    public void setMaxBatchesPerRun(int maxBatchesPerRun) {
        this.maxBatchesPerRun = maxBatchesPerRun;
    }

    @PostConstruct
    void validate() {
        if (fixedDelayMs < 1_000L || fixedDelayMs > 86_400_000L) {
            throw new IllegalStateException(
                    "systivex.proposals.expiry-sweep.fixed-delay-ms must be between 1000 and 86400000");
        }
        if (batchSize < 1 || batchSize > 1_000) {
            throw new IllegalStateException(
                    "systivex.proposals.expiry-sweep.batch-size must be between 1 and 1000");
        }
        if (maxBatchesPerRun < 1 || maxBatchesPerRun > 1_000) {
            throw new IllegalStateException(
                    "systivex.proposals.expiry-sweep.max-batches-per-run must be between 1 and 1000");
        }
    }
}
