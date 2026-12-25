package com.soubhagya.systivex.proposal.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * Enables the {@code @Scheduled} expiry sweep (D53 PR 4B) only when
 * {@code systivex.proposals.expiry-sweep.enabled=true} (the default).
 * Integration tests disable it in the shared context so background threads
 * never race lazy-expiry tests; sweeper tests call the sweeper explicitly.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(
        name = "systivex.proposals.expiry-sweep.enabled", havingValue = "true", matchIfMissing = true)
public class ProposalExpirySchedulingConfig {
}
