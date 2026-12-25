package com.soubhagya.systivex.http;

import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.function.Supplier;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpMethod;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * D53 token-bucket enforcement for {@code /api/**} only.
 *
 * <p>Client key is strictly {@code request.getRemoteAddr()} (fallback
 * {@code "unknown"}): {@code X-Forwarded-For}, {@code X-Real-IP}, and
 * {@code Forwarded} are never read, so spoofed forwarded headers cannot
 * bypass or poison the limit. {@code OPTIONS} requests are skipped here so
 * CORS preflight always works cleanly (with D51 CORS enabled the
 * {@code CorsFilter} ahead of this filter answers preflight and never
 * continues the chain; with CORS disabled, a skipped OPTIONS reaches JWT
 * authentication exactly as before D53); {@code /actuator/health/**} and
 * {@code /error} never match {@code /api/**} and are therefore exempt.
 * Registered in {@code SecurityConfig} after {@code CorsFilter} (when
 * enabled) and before JWT authentication, so unauthenticated floods are
 * rejected early.
 */
public class RateLimitFilter extends OncePerRequestFilter {

    private final InMemoryRateLimiter rateLimiter;
    private final boolean enabled;
    private final Supplier<MeterRegistry> meterRegistrySupplier;

    public RateLimitFilter(InMemoryRateLimiter rateLimiter, SystivexHttpProperties properties,
                           ObjectProvider<MeterRegistry> meterRegistry) {
        this(rateLimiter,
                properties == null || properties.getRateLimit().isEnabled(),
                meterRegistry == null ? null : meterRegistry::getIfAvailable);
    }

    public RateLimitFilter(InMemoryRateLimiter rateLimiter, boolean enabled,
                           MeterRegistry meterRegistry) {
        this(rateLimiter, enabled, () -> meterRegistry);
    }

    private RateLimitFilter(InMemoryRateLimiter rateLimiter, boolean enabled,
                            Supplier<MeterRegistry> meterRegistrySupplier) {
        this.rateLimiter = rateLimiter;
        this.enabled = enabled;
        this.meterRegistrySupplier = meterRegistrySupplier == null ? () -> null : meterRegistrySupplier;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!enabled) {
            return true;
        }
        if (HttpMethod.OPTIONS.name().equals(request.getMethod())) {
            return true;
        }
        return !HttpErrorResponses.isApiPath(request);
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        String remoteAddr = request.getRemoteAddr();
        String key = remoteAddr == null || remoteAddr.isBlank() ? "unknown" : remoteAddr;
        InMemoryRateLimiter.Result result = rateLimiter.tryAcquire(key);
        if (!result.allowed()) {
            incrementRejected();
            if (!response.isCommitted()) {
                HttpErrorResponses.writeRateLimited(request, response, result.retryAfterSeconds());
            }
            return;
        }
        filterChain.doFilter(request, response);
    }

    private void incrementRejected() {
        MeterRegistry registry = meterRegistrySupplier.get();
        if (registry != null) {
            registry.counter("systivex.http.rate_limit.rejected").increment();
        }
    }
}
