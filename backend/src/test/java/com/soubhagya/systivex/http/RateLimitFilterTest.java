package com.soubhagya.systivex.http;

import static org.assertj.core.api.Assertions.assertThat;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * D53 rate-limit filter: burst then 429 + Retry-After + meter, clock refill,
 * spoofed forwarded headers cannot bypass, bounded tracked clients, health
 * exemption, disabled bypass, OPTIONS (CORS preflight) bypass. Zero sleeps.
 */
class RateLimitFilterTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    static class MutableClock extends Clock {
        private Instant instant = Instant.parse("2026-12-25T00:00:00Z");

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

    static class CountingChain implements FilterChain {
        int invocations;

        @Override
        public void doFilter(ServletRequest request, ServletResponse response) {
            invocations++;
        }
    }

    private static MockHttpServletRequest request(String method, String uri, String remoteAddr) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, uri);
        request.setRemoteAddr(remoteAddr);
        return request;
    }

    private static MockHttpServletResponse perform(
            RateLimitFilter filter, MockHttpServletRequest request, CountingChain chain)
            throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, chain);
        return response;
    }

    @Test
    void burstUpToCapacityThen429WithRetryAfterExactJsonAndMeter() throws Exception {
        InMemoryRateLimiter limiter =
                new InMemoryRateLimiter(2, 20, 100, new MutableClock());
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RateLimitFilter filter = new RateLimitFilter(limiter, true, registry);
        CountingChain chain = new CountingChain();

        assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(200);
        assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(200);

        MockHttpServletResponse rejected =
                perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain);
        assertThat(chain.invocations).isEqualTo(2);
        assertThat(rejected.getStatus()).isEqualTo(429);
        assertThat(rejected.getHeader("Retry-After")).isNotNull();
        assertThat(Long.parseLong(rejected.getHeader("Retry-After"))).isGreaterThanOrEqualTo(1L);
        assertThat(rejected.getContentType()).contains(MediaType.APPLICATION_JSON_VALUE);
        JsonNode json = JSON.readTree(rejected.getContentAsString());
        assertThat(json.get("status").asInt()).isEqualTo(429);
        assertThat(json.get("error").asString()).isEqualTo("Too Many Requests");
        assertThat(json.get("message").asString()).isEqualTo("Rate limit exceeded; retry later");
        assertThat(json.get("path").asString()).isEqualTo("/api/v1/twin/entities");
        assertThat(json.get("fieldErrors").isNull()).isTrue();
        assertThat(registry.get("systivex.http.rate_limit.rejected").counter().count())
                .isEqualTo(1.0d);
    }

    @Test
    void advancingClockRefillsAndPermitsSubsequentRequests() throws Exception {
        MutableClock clock = new MutableClock();
        RateLimitFilter filter =
                new RateLimitFilter(new InMemoryRateLimiter(1, 10, 100, clock), true, null);
        CountingChain chain = new CountingChain();

        perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain);
        assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(429);

        clock.advance(Duration.ofMillis(100)); // +1 token at 10/sec
        assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(200);
    }

    @Test
    void spoofedForwardedHeadersFromSameRemoteAddrShareOneBucket() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(
                new InMemoryRateLimiter(1, 1, 100, new MutableClock()), true, null);
        CountingChain chain = new CountingChain();

        MockHttpServletRequest first = request("GET", "/api/v1/twin/entities", "127.0.0.1");
        first.addHeader("X-Forwarded-For", "203.0.113.1");
        assertThat(perform(filter, first, chain).getStatus()).isEqualTo(200);

        MockHttpServletRequest spoofed = request("GET", "/api/v1/twin/entities", "127.0.0.1");
        spoofed.addHeader("X-Forwarded-For", "203.0.113.99");
        spoofed.addHeader("X-Real-IP", "198.51.100.7");
        spoofed.addHeader("Forwarded", "for=192.0.2.1");
        assertThat(perform(filter, spoofed, chain).getStatus()).isEqualTo(429);

        // A genuinely different direct peer is a different bucket.
        assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "10.0.0.9"), chain)
                        .getStatus())
                .isEqualTo(200);
    }

    @Test
    void distinctRemoteFloodNeverExceedsMaxTrackedClients() throws Exception {
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(1000, 20, 3, new MutableClock());
        RateLimitFilter filter = new RateLimitFilter(limiter, true, null);
        CountingChain chain = new CountingChain();

        for (int i = 0; i < 50; i++) {
            perform(filter, request("GET", "/api/v1/twin/entities", "10.0.1." + i), chain);
            assertThat(limiter.trackedClientCount()).isLessThanOrEqualTo(3);
        }
        assertThat(chain.invocations).isEqualTo(50);
    }

    @Test
    void healthIsNeverRateLimitedEvenWhenApiBucketExhausted() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(
                new InMemoryRateLimiter(1, 1, 100, new MutableClock()), true, null);
        CountingChain chain = new CountingChain();

        perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain);
        assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(429);
        assertThat(perform(filter, request("GET", "/actuator/health", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(200);
        assertThat(perform(filter, request("GET", "/actuator/health/liveness", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(200);
        assertThat(perform(filter, request("GET", "/error", "127.0.0.1"), chain).getStatus())
                .isEqualTo(200);
    }

    @Test
    void disabledBypassesRateLimiting() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(
                new InMemoryRateLimiter(1, 1, 100, new MutableClock()), false, null);
        CountingChain chain = new CountingChain();

        for (int i = 0; i < 10; i++) {
            assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain)
                            .getStatus())
                    .isEqualTo(200);
        }
        assertThat(chain.invocations).isEqualTo(10);
    }

    @Test
    void optionsPreflightPassesThroughUncounted() throws Exception {
        InMemoryRateLimiter limiter = new InMemoryRateLimiter(1, 1, 100, new MutableClock());
        RateLimitFilter filter = new RateLimitFilter(limiter, true, null);
        CountingChain chain = new CountingChain();

        perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain);
        assertThat(perform(filter, request("GET", "/api/v1/twin/entities", "127.0.0.1"), chain)
                        .getStatus())
                .isEqualTo(429);

        MockHttpServletRequest preflight =
                request("OPTIONS", "/api/v1/twin/entities", "127.0.0.1");
        preflight.addHeader("Origin", "http://127.0.0.1:5173");
        preflight.addHeader("Access-Control-Request-Method", "GET");
        assertThat(perform(filter, preflight, chain).getStatus()).isEqualTo(200);
    }

    @Test
    void nullRemoteAddrFallsBackToUnknownBucket() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(
                new InMemoryRateLimiter(1, 1, 100, new MutableClock()), true, null);
        CountingChain chain = new CountingChain();
        MockHttpServletRequest nullRemote = request("GET", "/api/v1/twin/entities", null);
        MockHttpServletRequest blankRemote = request("GET", "/api/v1/twin/entities", "  ");

        assertThat(perform(filter, nullRemote, chain).getStatus()).isEqualTo(200);
        assertThat(perform(filter, blankRemote, chain).getStatus()).isEqualTo(429);
    }
}
