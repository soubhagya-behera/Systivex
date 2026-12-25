package com.soubhagya.systivex.http;

import java.time.Clock;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * Bounded-memory, per-client token bucket (D53). Continuous refill is driven
 * by an injectable {@link Clock} (millisecond resolution), so tests advance
 * time deterministically with zero sleeping.
 *
 * <p>Memory bound: the client map never exceeds {@code maxTrackedClients}.
 * When a new client arrives at capacity, stale <em>full</em> buckets (those
 * that have refilled to capacity — evicting one is semantically invisible,
 * a fresh bucket would start full) are pruned first; if still at capacity,
 * the least-recently-seen entry is evicted. That documented choice keeps the
 * invariant {@code trackedClientCount() <= maxTrackedClients} absolute,
 * at the cost of one evicted client regaining a full bucket.
 *
 * <p>A single lock guards the map and buckets: the control plane is
 * low-throughput by design, and one lock makes the bound race-free.
 */
public class InMemoryRateLimiter {

    /** Outcome of one acquire attempt; {@code retryAfterSeconds >= 1} when rejected. */
    public record Result(boolean allowed, long retryAfterSeconds) {
        static Result allowedResult() {
            return new Result(true, 0L);
        }

        static Result rejectedResult(long retryAfterSeconds) {
            return new Result(false, Math.max(1L, retryAfterSeconds));
        }
    }

    private final int capacity;
    private final int refillTokensPerSecond;
    private final int maxTrackedClients;
    private final Clock clock;
    private final Object lock = new Object();
    private final Map<String, Bucket> buckets = new HashMap<>();
    private long accessSequence;

    public InMemoryRateLimiter(SystivexHttpProperties.RateLimit rateLimit, Clock clock) {
        this(rateLimit.getCapacity(), rateLimit.getRefillTokensPerSecond(),
                rateLimit.getMaxTrackedClients(), clock);
    }

    public InMemoryRateLimiter(int capacity, int refillTokensPerSecond,
                               int maxTrackedClients, Clock clock) {
        if (capacity <= 0 || capacity > 100_000) {
            throw new IllegalStateException("rate-limit capacity must be between 1 and 100000");
        }
        if (refillTokensPerSecond <= 0 || refillTokensPerSecond > 100_000) {
            throw new IllegalStateException(
                    "rate-limit refill-tokens-per-second must be between 1 and 100000");
        }
        if (maxTrackedClients < 1 || maxTrackedClients > 1_000_000) {
            throw new IllegalStateException(
                    "rate-limit max-tracked-clients must be between 1 and 1000000");
        }
        this.capacity = capacity;
        this.refillTokensPerSecond = refillTokensPerSecond;
        this.maxTrackedClients = maxTrackedClients;
        this.clock = clock == null ? Clock.systemUTC() : clock;
    }

    public Result tryAcquire(String clientKey) {
        String key = normalize(clientKey);
        long now = clock.millis();
        synchronized (lock) {
            Bucket bucket = buckets.get(key);
            if (bucket == null) {
                if (buckets.size() >= maxTrackedClients) {
                    pruneStaleFullBuckets(now);
                    if (buckets.size() >= maxTrackedClients) {
                        evictLeastRecentlySeen();
                    }
                }
                bucket = new Bucket(capacity, now, ++accessSequence);
                buckets.put(key, bucket);
            }
            refill(bucket, now);
            bucket.lastSeenMillis = now;
            bucket.lastAccessSequence = ++accessSequence;
            if (bucket.tokens >= 1.0d) {
                bucket.tokens -= 1.0d;
                return Result.allowedResult();
            }
            double deficit = 1.0d - bucket.tokens;
            long retryAfter = (long) Math.ceil(deficit / refillTokensPerSecond);
            return Result.rejectedResult(retryAfter);
        }
    }

    public int trackedClientCount() {
        synchronized (lock) {
            return buckets.size();
        }
    }

    public int getCapacity() {
        return capacity;
    }

    public int getRefillTokensPerSecond() {
        return refillTokensPerSecond;
    }

    public int getMaxTrackedClients() {
        return maxTrackedClients;
    }

    static String normalize(String clientKey) {
        return clientKey == null || clientKey.isBlank() ? "unknown" : clientKey;
    }

    private void refill(Bucket bucket, long nowMillis) {
        long elapsed = nowMillis - bucket.lastRefillMillis;
        if (elapsed <= 0) {
            return;
        }
        double added = elapsed * (double) refillTokensPerSecond / 1000.0d;
        bucket.tokens = Math.min((double) capacity, bucket.tokens + added);
        bucket.lastRefillMillis = nowMillis;
    }

    private void pruneStaleFullBuckets(long nowMillis) {
        Iterator<Map.Entry<String, Bucket>> it = buckets.entrySet().iterator();
        while (it.hasNext() && buckets.size() >= maxTrackedClients) {
            Bucket bucket = it.next().getValue();
            refill(bucket, nowMillis);
            if (bucket.tokens >= (double) capacity) {
                it.remove();
            }
        }
    }

    private void evictLeastRecentlySeen() {
        String victim = null;
        long victimSequence = Long.MAX_VALUE;
        for (Map.Entry<String, Bucket> entry : buckets.entrySet()) {
            if (entry.getValue().lastAccessSequence < victimSequence) {
                victimSequence = entry.getValue().lastAccessSequence;
                victim = entry.getKey();
            }
        }
        if (victim != null) {
            buckets.remove(victim);
        }
    }

    private static final class Bucket {
        private double tokens;
        private long lastRefillMillis;
        private long lastSeenMillis;
        private long lastAccessSequence;

        Bucket(double tokens, long nowMillis, long sequence) {
            this.tokens = tokens;
            this.lastRefillMillis = nowMillis;
            this.lastSeenMillis = nowMillis;
            this.lastAccessSequence = sequence;
        }
    }
}
