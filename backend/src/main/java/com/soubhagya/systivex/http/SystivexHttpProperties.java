package com.soubhagya.systivex.http;

import jakarta.annotation.PostConstruct;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * HTTP hardening bounds (D53, PR 4A) bound from {@code systivex.http.*}.
 * Registered as a {@code @ConfigurationProperties} bean in {@code SecurityConfig};
 * validation is fail-closed at startup on any out-of-range bound.
 */
@Validated
@ConfigurationProperties("systivex.http")
public class SystivexHttpProperties {

    public static final long MIN_MAX_REQUEST_BODY_BYTES = 1024L;
    public static final long MAX_MAX_REQUEST_BODY_BYTES = 10_485_760L;

    private long maxRequestBodyBytes = 262144L;

    private final RateLimit rateLimit = new RateLimit();

    public long getMaxRequestBodyBytes() {
        return maxRequestBodyBytes;
    }

    public void setMaxRequestBodyBytes(long maxRequestBodyBytes) {
        this.maxRequestBodyBytes = maxRequestBodyBytes;
    }

    public RateLimit getRateLimit() {
        return rateLimit;
    }

    @PostConstruct
    void validate() {
        if (maxRequestBodyBytes < MIN_MAX_REQUEST_BODY_BYTES
                || maxRequestBodyBytes > MAX_MAX_REQUEST_BODY_BYTES) {
            throw new IllegalStateException(
                    "systivex.http.max-request-body-bytes must be between "
                            + MIN_MAX_REQUEST_BODY_BYTES + " and " + MAX_MAX_REQUEST_BODY_BYTES);
        }
        rateLimit.validate();
    }

    /** Bounded-memory token-bucket settings for {@code /api/**} (D53). */
    public static class RateLimit {

        private boolean enabled = true;
        private int capacity = 120;
        private int refillTokensPerSecond = 20;
        private int maxTrackedClients = 10_000;

        public boolean isEnabled() {
            return enabled;
        }

        public void setEnabled(boolean enabled) {
            this.enabled = enabled;
        }

        public int getCapacity() {
            return capacity;
        }

        public void setCapacity(int capacity) {
            this.capacity = capacity;
        }

        public int getRefillTokensPerSecond() {
            return refillTokensPerSecond;
        }

        public void setRefillTokensPerSecond(int refillTokensPerSecond) {
            this.refillTokensPerSecond = refillTokensPerSecond;
        }

        public int getMaxTrackedClients() {
            return maxTrackedClients;
        }

        public void setMaxTrackedClients(int maxTrackedClients) {
            this.maxTrackedClients = maxTrackedClients;
        }

        @PostConstruct
        void validate() {
            if (capacity <= 0 || capacity > 100_000) {
                throw new IllegalStateException(
                        "systivex.http.rate-limit.capacity must be between 1 and 100000");
            }
            if (refillTokensPerSecond <= 0 || refillTokensPerSecond > 100_000) {
                throw new IllegalStateException(
                        "systivex.http.rate-limit.refill-tokens-per-second must be between 1 and 100000");
            }
            if (maxTrackedClients < 1 || maxTrackedClients > 1_000_000) {
                throw new IllegalStateException(
                        "systivex.http.rate-limit.max-tracked-clients must be between 1 and 1000000");
            }
        }
    }
}
