package com.soubhagya.systivex.proposal.service;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/**
 * Registers {@link SystivexProposalExpiryProperties} unconditionally so the
 * sweeper bean always exists (explicit tests drive it directly); only the
 * actual scheduling is conditional ({@link ProposalExpirySchedulingConfig}).
 */
@Configuration
@EnableConfigurationProperties(SystivexProposalExpiryProperties.class)
public class ProposalExpiryPropertiesConfig {
}
