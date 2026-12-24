package com.soubhagya.systivex.security;

import jakarta.annotation.PostConstruct;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.validation.annotation.Validated;

@Validated
public class SystivexSecurityProperties {

    private boolean enabled = true;

    private String issuerUri;

    private String jwkSetUri;

    private String acceptedAudience = "systivex";

    private String roleClaim = "roles";

    private long clockSkewSeconds = 60;

    private Set<String> allowedRoles =
            new LinkedHashSet<>(
                    Set.of("TWIN_READ", "TWIN_ANALYZE", "TWIN_OPERATOR", "TWIN_ADMIN",
                            "TWIN_APPROVER"));

    private final Cors cors = new Cors();

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public String getIssuerUri() {
        return issuerUri;
    }

    public void setIssuerUri(String issuerUri) {
        this.issuerUri = trim(issuerUri);
    }

    public String getJwkSetUri() {
        return jwkSetUri;
    }

    public void setJwkSetUri(String jwkSetUri) {
        this.jwkSetUri = trim(jwkSetUri);
    }

    public String getAcceptedAudience() {
        return acceptedAudience;
    }

    public void setAcceptedAudience(String acceptedAudience) {
        this.acceptedAudience = trim(acceptedAudience);
    }

    public String getRoleClaim() {
        return roleClaim;
    }

    public void setRoleClaim(String roleClaim) {
        this.roleClaim = trim(roleClaim);
    }

    public long getClockSkewSeconds() {
        return clockSkewSeconds;
    }

    public void setClockSkewSeconds(long clockSkewSeconds) {
        this.clockSkewSeconds = clockSkewSeconds;
    }

    public Set<String> getAllowedRoles() {
        return allowedRoles;
    }

    public void setAllowedRoles(Set<String> allowedRoles) {
        this.allowedRoles = allowedRoles == null ? new LinkedHashSet<>() : new LinkedHashSet<>(allowedRoles);
    }

    public Cors getCors() {
        return cors;
    }

    /**
     * CORS settings bound from {@code systivex.security.cors.*} (registered as
     * its own {@code @ConfigurationProperties} bean in {@code SecurityConfig};
     * the JWT bean above binds {@code systivex.security.jwt.*}). Empty means
     * CORS is disabled entirely — the pre-D51 behavior. Non-empty origins are
     * exact, fail-closed values: no wildcards, no paths.
     */
    public static class Cors {

        private List<String> allowedOrigins = new ArrayList<>();

        public List<String> getAllowedOrigins() {
            return allowedOrigins;
        }

        public void setAllowedOrigins(List<String> allowedOrigins) {
            if (allowedOrigins == null
                    || (allowedOrigins.size() == 1 && isBlank(allowedOrigins.get(0)))) {
                // A sole blank entry is the empty-placeholder artifact
                // (${SYSTIVEX_CORS_ALLOWED_ORIGINS:} with no value set):
                // treat it as "unset", never as a configured origin.
                this.allowedOrigins = new ArrayList<>();
            } else {
                this.allowedOrigins = new ArrayList<>(allowedOrigins);
            }
        }

        @PostConstruct
        void validate() {
            validateAllowedOrigins(allowedOrigins);
        }
    }

    /**
     * Fail-closed CORS origin validation (D51): every entry must be an exact
     * {@code http(s)://host[:port]} origin — scheme http/https, non-blank
     * host, no path (not even {@code /}), query, fragment, or userInfo, and
     * no wildcard character anywhere.
     */
    static void validateAllowedOrigins(List<String> origins) {
        if (origins == null || origins.isEmpty()) {
            return;
        }
        for (String raw : origins) {
            String origin = raw == null ? "" : raw.trim();
            if (origin.isEmpty()) {
                throw new IllegalStateException(
                        "systivex.security.cors.allowed-origins must not contain blank entries");
            }
            if (origin.contains("*")) {
                throw new IllegalStateException(
                        "systivex.security.cors.allowed-origins must not contain wildcards");
            }
            URI uri;
            try {
                uri = new URI(origin);
            } catch (URISyntaxException e) {
                throw new IllegalStateException(
                        "systivex.security.cors.allowed-origins entries must be valid origins");
            }
            String scheme = uri.getScheme();
            if (scheme == null
                    || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))) {
                throw new IllegalStateException(
                        "systivex.security.cors.allowed-origins entries must use http or https");
            }
            if (uri.getHost() == null || uri.getHost().isBlank()) {
                throw new IllegalStateException(
                        "systivex.security.cors.allowed-origins entries must have a host");
            }
            if (uri.getPath() != null && !uri.getPath().isEmpty()) {
                throw new IllegalStateException(
                        "systivex.security.cors.allowed-origins entries must not contain a path");
            }
            if (uri.getQuery() != null || uri.getFragment() != null || uri.getUserInfo() != null) {
                throw new IllegalStateException(
                        "systivex.security.cors.allowed-origins entries must not contain "
                                + "query, fragment, or userInfo");
            }
        }
    }

    @PostConstruct
    void validate() {
        if (!enabled) {
            throw new IllegalStateException(
                    "systivex.security.jwt.enabled must remain true and cannot be disabled");
        }
        if (isBlank(issuerUri)) {
            throw new IllegalStateException("systivex.security.jwt.issuer-uri is required");
        }
        if (!isUrl(issuerUri)) {
            throw new IllegalStateException("systivex.security.jwt.issuer-uri must be an HTTP(S) URL");
        }
        if (!isBlank(jwkSetUri) && !isUrl(jwkSetUri)) {
            throw new IllegalStateException("systivex.security.jwt.jwk-set-uri must be an HTTP(S) URL");
        }
        if (isBlank(acceptedAudience)) {
            throw new IllegalStateException("systivex.security.jwt.accepted-audience is required");
        }
        if (isBlank(roleClaim)) {
            throw new IllegalStateException("systivex.security.jwt.role-claim is required");
        }
        if (clockSkewSeconds < 0 || clockSkewSeconds > 300) {
            throw new IllegalStateException(
                    "systivex.security.jwt.clock-skew-seconds must be between 0 and 300");
        }
        if (allowedRoles.isEmpty()) {
            throw new IllegalStateException("systivex.security.jwt.allowed-roles must not be empty");
        }
        validateAllowedOrigins(cors.getAllowedOrigins());
    }

    private static String trim(String value) {
        return value == null ? null : value.trim();
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private static boolean isUrl(String value) {
        return value.startsWith("http://") || value.startsWith("https://");
    }
}