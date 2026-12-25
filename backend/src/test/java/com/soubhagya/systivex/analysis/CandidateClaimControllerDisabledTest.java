package com.soubhagya.systivex.analysis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.soubhagya.systivex.evidence.EvidencePacketAssembler;
import com.soubhagya.systivex.security.SecurityConfig;
import com.soubhagya.systivex.security.TestJwt;
import com.soubhagya.systivex.security.TestJwtIntegrationConfig;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * D54 default-off proof at the HTTP boundary: with no
 * {@code EvidenceGenerationService} bean (provider disabled), an authorized
 * {@code TWIN_ANALYZE} request gets the fixed safe 503 and the assembler is
 * never invoked. Zero Docker.
 */
@WebMvcTest(controllers = CandidateClaimController.class)
@Import({TestJwtIntegrationConfig.class, SecurityConfig.class, CandidateClaimService.class})
@TestPropertySource(properties = {
    "systivex.security.jwt.issuer-uri=https://test-issuer",
    "systivex.security.jwt.accepted-audience=systivex",
    "systivex.security.jwt.role-claim=roles",
    "systivex.security.jwt.clock-skew-seconds=60",
    "systivex.security.jwt.allowed-roles=TWIN_READ,TWIN_ANALYZE,TWIN_OPERATOR,TWIN_ADMIN,TWIN_APPROVER"
})
class CandidateClaimControllerDisabledTest {

    @TestConfiguration(proxyBeanMethods = false)
    @EnableWebSecurity
    static class WebSecurityTestConfig {
    }

    @MockitoBean
    EvidencePacketAssembler assembler;

    @Autowired
    MockMvc mockMvc;

    @Test
    void disabledProviderReturns503WithoutAssembling() throws Exception {
        var result = mockMvc.perform(post("/api/v1/twin/analysis/claims")
                        .header(HttpHeaders.AUTHORIZATION,
                                "Bearer " + TestJwt.token(List.of("TWIN_ANALYZE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"BASELINE\",\"rootEntityIds\":[\""
                                + UUID.randomUUID() + "\"]}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.status").value(503))
                .andExpect(jsonPath("$.error").value("Service Unavailable"))
                .andExpect(jsonPath("$.message")
                        .value("Local evidence-grounded analysis is disabled in this environment"))
                .andExpect(jsonPath("$.path").value("/api/v1/twin/analysis/claims"))
                .andReturn();

        assertThat(result.getResponse().getContentAsString())
                .doesNotContain("11434", "sha256:", "ollama");
        org.mockito.Mockito.verifyNoInteractions(assembler);
    }
}
