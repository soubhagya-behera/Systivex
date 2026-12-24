package com.soubhagya.systivex.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * D51 fail-closed CORS origin validation: CORS stays disabled by default
 * (empty list), and every configured entry must be an exact http(s) origin
 * with no wildcards, path, query, fragment, or userInfo.
 */
class CorsAllowedOriginsTest {

    private static SystivexSecurityProperties validWithOrigins(List<String> origins) {
        SystivexSecurityProperties properties = new SystivexSecurityProperties();
        properties.setIssuerUri("https://issuer.example");
        properties.getCors().setAllowedOrigins(origins);
        return properties;
    }

    @Test
    void emptyByDefaultPassesAndStaysDisabled() {
        SystivexSecurityProperties properties = new SystivexSecurityProperties();
        properties.setIssuerUri("https://issuer.example");
        properties.validate();
        assertThat(properties.getCors().getAllowedOrigins()).isEmpty();
    }

    @Test
    void validLoopbackOriginIsAccepted() {
        validWithOrigins(List.of("http://127.0.0.1:5173")).validate();
    }

    @Test
    void validHttpsAndMultipleOriginsAreAccepted() {
        validWithOrigins(List.of("https://console.example.com", "http://127.0.0.1:4173"))
                .validate();
    }

    @Test
    void soleBlankPlaceholderEntryMeansUnset() {
        SystivexSecurityProperties properties = validWithOrigins(List.of(""));
        properties.validate();
        assertThat(properties.getCors().getAllowedOrigins()).isEmpty();
    }

    @Test
    void wildcardsAreRejected() {
        assertThatThrownBy(() -> validWithOrigins(List.of("*")).validate())
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> validWithOrigins(List.of("http://*.example.com")).validate())
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> validWithOrigins(List.of("http://127.0.0.1:*")).validate())
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void trailingSlashAndPathsAreRejected() {
        assertThatThrownBy(() -> validWithOrigins(List.of("http://127.0.0.1:5173/")).validate())
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> validWithOrigins(List.of("http://127.0.0.1:5173/api")).validate())
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void nonHttpSchemesAndMissingSchemeAreRejected() {
        assertThatThrownBy(() -> validWithOrigins(List.of("ftp://127.0.0.1:5173")).validate())
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> validWithOrigins(List.of("127.0.0.1:5173")).validate())
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void queryFragmentAndUserInfoAreRejected() {
        assertThatThrownBy(() -> validWithOrigins(List.of("http://127.0.0.1:5173?x=1")).validate())
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> validWithOrigins(List.of("http://127.0.0.1:5173#frag")).validate())
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> validWithOrigins(List.of("http://user@127.0.0.1:5173")).validate())
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void blankEntriesAmongValidOriginsAreRejected() {
        assertThatThrownBy(() -> validWithOrigins(
                        List.of("http://127.0.0.1:5173", " ")).validate())
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> validWithOrigins(
                        List.of("http://127.0.0.1:5173", "")).validate())
                .isInstanceOf(IllegalStateException.class);
    }

    @Test
    void corsBeanStandaloneValidationMirrorsPropertiesValidation() {
        SystivexSecurityProperties.Cors cors = new SystivexSecurityProperties.Cors();
        cors.setAllowedOrigins(List.of("*"));
        assertThatThrownBy(cors::validate).isInstanceOf(IllegalStateException.class);

        SystivexSecurityProperties.Cors ok = new SystivexSecurityProperties.Cors();
        ok.setAllowedOrigins(List.of("http://127.0.0.1:5173"));
        ok.validate();
    }
}
