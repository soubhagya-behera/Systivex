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
 * D51: with an exact origin configured, an allowed preflight through the
 * production {@code SecurityConfig} chain returns 200 with that exact
 * {@code Access-Control-Allow-Origin} and no credentials header; a
 * disallowed origin is rejected with 403 and no allow-origin header. Runs
 * without a database (WebMvc slice + test JWT decoder).
 */
@WebMvcTest(controllers = CorsPreflightEnabledTest.TestController.class)
@Import(SecurityConfig.class)
@TestPropertySource(properties = {
    "systivex.security.jwt.issuer-uri=https://test-issuer",
    "systivex.security.jwt.accepted-audience=systivex",
    "systivex.security.cors.allowed-origins=http://127.0.0.1:5173"
})
class CorsPreflightEnabledTest {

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
    void preflightFromConfiguredOriginSucceedsWithExactOriginAndNoCredentials() throws Exception {
        mockMvc.perform(options("/api/v1/twin/entities")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:5173")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, HttpMethod.GET.name())
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Authorization"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN,
                        "http://127.0.0.1:5173"))
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_CREDENTIALS));
    }

    @Test
    void preflightFromDisallowedOriginIsRejectedWithoutAllowOrigin() throws Exception {
        mockMvc.perform(options("/api/v1/twin/entities")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:9999")
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, HttpMethod.GET.name())
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Authorization"))
                .andExpect(status().isForbidden())
                .andExpect(header().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN));
    }
}
