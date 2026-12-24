package com.soubhagya.systivex.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.test.context.TestPropertySource;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * D51: with no CORS origins configured (the default), an OPTIONS preflight
 * through the production {@code SecurityConfig} chain is denied (401 from
 * the authentication entry point, since no CorsFilter is registered and the
 * unauthenticated request reaches the resource server before deny-all) and
 * emits no CORS headers — the pre-D51 behavior is preserved exactly. Runs
 * without a database (WebMvc slice + mocked JWT decoder).
 */
@WebMvcTest(controllers = CorsPreflightDisabledTest.TestController.class)
@Import(SecurityConfig.class)
@TestPropertySource(properties = {
    "systivex.security.jwt.issuer-uri=https://test-issuer",
    "systivex.security.jwt.accepted-audience=systivex"
})
class CorsPreflightDisabledTest {

    @RestController
    @RequestMapping("/api/v1/twin")
    static class TestController {
        @GetMapping("/entities")
        String entities() {
            return "ok";
        }
    }

    @TestConfiguration(proxyBeanMethods = false)
    @EnableWebSecurity
    static class WebSecurityTestConfig {
    }

    @MockitoBean
    JwtDecoder jwtDecoder;

    @Autowired
    MockMvc mockMvc;

    @Test
    void preflightWithoutConfiguredOriginsIsDeniedWithoutCorsHeaders() throws Exception {
        mockMvc.perform(options("/api/v1/twin/entities")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:5173")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, HttpMethod.GET.name())
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Authorization"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN))
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_CREDENTIALS));
    }
}
