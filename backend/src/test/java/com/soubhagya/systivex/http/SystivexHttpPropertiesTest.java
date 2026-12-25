package com.soubhagya.systivex.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/**
 * D53: defaults are the documented bounds and every out-of-range value fails
 * closed at startup validation (never silently defaulted).
 */
class SystivexHttpPropertiesTest {

    @Test
    void defaultsMatchDocumentedBoundsAndValidate() {
        SystivexHttpProperties properties = new SystivexHttpProperties();
        properties.validate();
        assertThat(properties.getMaxRequestBodyBytes()).isEqualTo(262144L);
        assertThat(properties.getRateLimit().isEnabled()).isTrue();
        assertThat(properties.getRateLimit().getCapacity()).isEqualTo(120);
        assertThat(properties.getRateLimit().getRefillTokensPerSecond()).isEqualTo(20);
        assertThat(properties.getRateLimit().getMaxTrackedClients()).isEqualTo(10_000);
    }

    @Test
    void boundaryValuesAreAccepted() {
        SystivexHttpProperties low = new SystivexHttpProperties();
        low.setMaxRequestBodyBytes(1024L);
        low.getRateLimit().setCapacity(1);
        low.getRateLimit().setRefillTokensPerSecond(1);
        low.getRateLimit().setMaxTrackedClients(1);
        low.validate();

        SystivexHttpProperties high = new SystivexHttpProperties();
        high.setMaxRequestBodyBytes(10_485_760L);
        high.getRateLimit().setCapacity(100_000);
        high.getRateLimit().setRefillTokensPerSecond(100_000);
        high.getRateLimit().setMaxTrackedClients(1_000_000);
        high.validate();
    }

    @Test
    void invalidBodySizesAreRejected() {
        for (long value : new long[] {0L, -1L, 1023L, 10_485_761L, Long.MAX_VALUE}) {
            SystivexHttpProperties properties = new SystivexHttpProperties();
            properties.setMaxRequestBodyBytes(value);
            assertThatThrownBy(properties::validate)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("systivex.http.max-request-body-bytes");
        }
    }

    @Test
    void invalidCapacitiesAreRejected() {
        for (int value : new int[] {0, -1, 100_001}) {
            SystivexHttpProperties properties = new SystivexHttpProperties();
            properties.getRateLimit().setCapacity(value);
            assertThatThrownBy(properties::validate)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("capacity");
        }
    }

    @Test
    void invalidRefillsAreRejected() {
        for (int value : new int[] {0, -5, 100_001}) {
            SystivexHttpProperties properties = new SystivexHttpProperties();
            properties.getRateLimit().setRefillTokensPerSecond(value);
            assertThatThrownBy(properties::validate)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("refill-tokens-per-second");
        }
    }

    @Test
    void invalidMaxTrackedClientsAreRejected() {
        for (int value : new int[] {0, -1, 1_000_001}) {
            SystivexHttpProperties properties = new SystivexHttpProperties();
            properties.getRateLimit().setMaxTrackedClients(value);
            assertThatThrownBy(properties::validate)
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("max-tracked-clients");
        }
    }

    @Test
    void rateLimitSubBeanValidationAlsoFailsClosed() {
        SystivexHttpProperties.RateLimit rateLimit = new SystivexHttpProperties.RateLimit();
        rateLimit.setCapacity(0);
        assertThatThrownBy(rateLimit::validate).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void limiterConstructorRejectsInvalidBoundsToo() {
        assertThatThrownBy(() -> new InMemoryRateLimiter(0, 20, 10, null))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new InMemoryRateLimiter(10, 0, 10, null))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new InMemoryRateLimiter(10, 20, 0, null))
                .isInstanceOf(IllegalStateException.class);
    }
}
