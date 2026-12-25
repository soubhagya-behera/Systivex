package com.soubhagya.systivex.proposal.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/**
 * D53 PR 4B: expiry-sweep defaults are the documented bounds and every
 * out-of-range value fails closed at startup validation.
 */
class SystivexProposalExpiryPropertiesTest {

    @Test
    void defaultsMatchDocumentedBoundsAndValidate() {
        SystivexProposalExpiryProperties properties = new SystivexProposalExpiryProperties();
        properties.validate();
        assertThat(properties.isEnabled()).isTrue();
        assertThat(properties.getFixedDelayMs()).isEqualTo(60_000L);
        assertThat(properties.getBatchSize()).isEqualTo(100);
        assertThat(properties.getMaxBatchesPerRun()).isEqualTo(50);
    }

    @Test
    void boundaryValuesAreAccepted() {
        SystivexProposalExpiryProperties low = new SystivexProposalExpiryProperties();
        low.setFixedDelayMs(1_000L);
        low.setBatchSize(1);
        low.setMaxBatchesPerRun(1);
        low.validate();

        SystivexProposalExpiryProperties high = new SystivexProposalExpiryProperties();
        high.setFixedDelayMs(86_400_000L);
        high.setBatchSize(1_000);
        high.setMaxBatchesPerRun(1_000);
        high.validate();
    }

    @Test
    void invalidFixedDelaysAreRejected() {
        for (long value : new long[] {0L, -1L, 999L, 86_400_001L}) {
            SystivexProposalExpiryProperties properties = new SystivexProposalExpiryProperties();
            properties.setFixedDelayMs(value);
            assertThatThrownBy(properties::validate)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("fixed-delay-ms");
        }
    }

    @Test
    void invalidBatchSizesAreRejected() {
        for (int value : new int[] {0, -1, 1_001}) {
            SystivexProposalExpiryProperties properties = new SystivexProposalExpiryProperties();
            properties.setBatchSize(value);
            assertThatThrownBy(properties::validate)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("batch-size");
        }
    }

    @Test
    void invalidMaxBatchesAreRejected() {
        for (int value : new int[] {0, -1, 1_001}) {
            SystivexProposalExpiryProperties properties = new SystivexProposalExpiryProperties();
            properties.setMaxBatchesPerRun(value);
            assertThatThrownBy(properties::validate)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("max-batches-per-run");
        }
    }
}
