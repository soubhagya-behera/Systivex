package com.soubhagya.systivex.twin;

import com.soubhagya.systivex.security.TestJwt;
import com.soubhagya.systivex.security.TestJwtIntegrationConfig;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * One throwaway PostgreSQL per test JVM, shared by all integration tests.
 * A single container (instead of one per test class) keeps the suite stable
 * on machines where rapid container churn breaks port forwarding.
 * Nothing here touches the developer's local database.
 */
@Import(TestJwtIntegrationConfig.class)
public abstract class AbstractPostgresIntegrationTest {

    private static final PostgreSQLContainer POSTGRES =
            new PostgreSQLContainer("postgres:18-alpine");

    static {
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void postgresProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        // Every Spring test context keeps its own connection pool alive for the
        // whole run against this one shared container (default max_connections
        // 100, minus 3 reserved). The Hikari default of 10 per context lets the
        // aggregate creep close to that ceiling and intermittently exhaust it,
        // so bound each pool tightly. Concurrent tests only hold a connection
        // while actually working, so a small cap merely serialises them.
        registry.add("spring.datasource.hikari.maximum-pool-size", () -> 5);
        registry.add("spring.datasource.hikari.minimum-idle", () -> 0);
        registry.add("systivex.security.jwt.issuer-uri", () -> TestJwt.ISSUER);
        registry.add("systivex.security.jwt.accepted-audience", () -> TestJwt.AUDIENCE);
        registry.add("systivex.security.jwt.role-claim", () -> "roles");
        registry.add("systivex.security.jwt.clock-skew-seconds", () -> 60L);
        registry.add("systivex.security.jwt.allowed-roles", () ->
                "TWIN_READ,TWIN_ANALYZE,TWIN_OPERATOR,TWIN_ADMIN,TWIN_APPROVER");
        // D53: the shared integration context receives hundreds of rapid-fire
        // loopback requests from MockMvc; raise only the test bucket capacity
        // so production defaults (enabled=true, capacity=120, refill=20/s in
        // application.example.properties) stay untouched and no test hits 429.
        // The real RateLimitFilter still runs on every request.
        registry.add("systivex.http.rate-limit.capacity", () -> 100000);
        // D53 PR 4B: never let the background expiry sweeper race the lazy
        // expiry integration tests; sweeper tests drive it explicitly.
        registry.add("systivex.proposals.expiry-sweep.enabled", () -> false);
    }
}
