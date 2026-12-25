package com.soubhagya.systivex.http;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

/**
 * D53 token bucket core semantics with an injectable Clock: zero sleeps.
 */
class InMemoryRateLimiterTest {

    static class MutableClock extends Clock {
        private Instant instant;

        MutableClock(Instant instant) {
            this.instant = instant;
        }

        void advance(Duration duration) {
            instant = instant.plus(duration);
        }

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
            return instant;
        }

        @Override
        public long millis() {
            return instant.toEpochMilli();
        }
    }

    private static MutableClock clock() {
        return new MutableClock(Instant.parse("2026-12-25T00:00:00Z"));
    }

    @Test
    void allowsFullBurstUpToCapacityThenRejectsWithRetryAfter() {
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(3, 20, 100, clock());

        assertThat(limiter.tryAcquire("127.0.0.1").allowed()).isTrue();
        assertThat(limiter.tryAcquire("127.0.0.1").allowed()).isTrue();
        assertThat(limiter.tryAcquire("127.0.0.1").allowed()).isTrue();
        InMemoryRateLimiter.Result rejected = limiter.tryAcquire("127.0.0.1");
        assertThat(rejected.allowed()).isFalse();
        assertThat(rejected.retryAfterSeconds()).isGreaterThanOrEqualTo(1L);
    }

    @Test
    void advancingClockRefillsTokens() {
        MutableClock clock = clock();
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(2, 10, 100, clock);
        assertThat(limiter.tryAcquire("a").allowed()).isTrue();
        assertThat(limiter.tryAcquire("a").allowed()).isTrue();
        assertThat(limiter.tryAcquire("a").allowed()).isFalse();

        clock.advance(Duration.ofMillis(100)); // +1 token at 10/sec
        assertThat(limiter.tryAcquire("a").allowed()).isTrue();
        assertThat(limiter.tryAcquire("a").allowed()).isFalse();

        clock.advance(Duration.ofSeconds(10)); // fully refilled, capped at capacity
        assertThat(limiter.tryAcquire("a").allowed()).isTrue();
        assertThat(limiter.tryAcquire("a").allowed()).isTrue();
        assertThat(limiter.tryAcquire("a").allowed()).isFalse();
    }

    @Test
    void distinctClientsHaveSeparateBuckets() {
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(1, 1, 100, clock());
        assertThat(limiter.tryAcquire("a").allowed()).isTrue();
        assertThat(limiter.tryAcquire("a").allowed()).isFalse();
        assertThat(limiter.tryAcquire("b").allowed()).isTrue();
        assertThat(limiter.trackedClientCount()).isEqualTo(2);
    }

    @Test
    void nullAndBlankKeysShareUnknownBucket() {
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(1, 1, 100, clock());
        assertThat(limiter.tryAcquire(null).allowed()).isTrue();
        assertThat(limiter.tryAcquire("").allowed()).isFalse();
        assertThat(limiter.tryAcquire("   ").allowed()).isFalse();
        assertThat(limiter.trackedClientCount()).isEqualTo(1);
    }

    @Test
    void distinctPeerFloodNeverExceedsMaxTrackedClients() {
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(100, 20, 5, clock());
        for (int i = 0; i < 500; i++) {
            limiter.tryAcquire("10.0.0." + i);
            assertThat(limiter.trackedClientCount()).isLessThanOrEqualTo(5);
        }
        assertThat(limiter.trackedClientCount()).isEqualTo(5);
    }

    @Test
    void staleFullBucketsArePrunedBeforeLruEviction() {
        MutableClock clock = clock();
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(1, 100, 2, clock);
        assertThat(limiter.tryAcquire("old-full-soon").allowed()).isTrue();
        assertThat(limiter.tryAcquire("recent").allowed()).isTrue();
        // After 1s both buckets are full again; a new client prunes a full
        // bucket instead of evicting a non-full one, and stays bounded.
        clock.advance(Duration.ofSeconds(1));
        assertThat(limiter.tryAcquire("newcomer").allowed()).isTrue();
        assertThat(limiter.trackedClientCount()).isLessThanOrEqualTo(2);
    }

    @Test
    void evictedClientRegainsFreshFullBucketWhenStillAtCapacity() {
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(1, 1, 2, clock());
        assertThat(limiter.tryAcquire("a").allowed()).isTrue();
        assertThat(limiter.tryAcquire("b").allowed()).isTrue();
        // At capacity, no full buckets (no time passed): LRU entry evicted.
        assertThat(limiter.tryAcquire("c").allowed()).isTrue();
        assertThat(limiter.trackedClientCount()).isEqualTo(2);
        assertThat(limiter.tryAcquire("c").allowed()).isFalse();
    }
}
