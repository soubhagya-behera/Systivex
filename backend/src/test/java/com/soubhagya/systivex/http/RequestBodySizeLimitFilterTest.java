package com.soubhagya.systivex.http;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.soubhagya.systivex.twin.api.ErrorResponse;
import com.soubhagya.systivex.twin.api.RestExceptionHandler;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.MediaType;
import org.springframework.mock.http.MockHttpInputMessage;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * D53 body-size cap: within-limit passes, declared Content-Length over the
 * cap fast-rejects 413, chunked/unknown-length streams over the cap reject
 * 413 (including the Jackson-wrapped path via RestExceptionHandler), and
 * non-/api/** paths are unaffected. Zero Docker, zero sleeps.
 */
class RequestBodySizeLimitFilterTest {

    private static final long MAX = 1024L;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @RestController
    static class EchoController {
        @PostMapping("/api/test/echo")
        String echo(@RequestBody String body) {
            return "len:" + body.length();
        }
    }

    /** Simulates a chunked request: no declared length, streamed content. */
    static class ChunkedRequest extends MockHttpServletRequest {
        ChunkedRequest(byte[] content) {
            super("POST", "/api/v1/twin/entities");
            setContent(content);
        }

        @Override
        public long getContentLengthLong() {
            return -1L;
        }

        @Override
        public int getContentLength() {
            return -1;
        }
    }

    /** Simulates a declared Content-Length over the cap with a small body. */
    static class OversizedDeclaredRequest extends MockHttpServletRequest {
        OversizedDeclaredRequest() {
            super("POST", "/api/v1/twin/entities");
            setContent("hi".getBytes(StandardCharsets.UTF_8));
        }

        @Override
        public long getContentLengthLong() {
            return 999999L;
        }

        @Override
        public int getContentLength() {
            return 999999;
        }
    }

    static class RecordingChain implements FilterChain {
        boolean invoked;
        byte[] readBody = new byte[0];

        @Override
        public void doFilter(ServletRequest request, ServletResponse response) throws java.io.IOException {
            invoked = true;
            HttpServletRequest http = (HttpServletRequest) request;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[64];
            int n;
            var in = http.getInputStream();
            while ((n = in.read(buffer)) != -1) {
                out.write(buffer, 0, n);
            }
            readBody = out.toByteArray();
        }
    }

    private static byte[] bytes(int size) {
        return "x".repeat(size).getBytes(StandardCharsets.UTF_8);
    }

    private static void assertPayloadTooLarge(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(response.getContentType()).contains(MediaType.APPLICATION_JSON_VALUE);
        JsonNode json = JSON.readTree(response.getContentAsString());
        assertThat(json.get("status").asInt()).isEqualTo(413);
        assertThat(json.get("error").asString()).isEqualTo("Payload Too Large");
        assertThat(json.get("message").asString())
                .isEqualTo("Request body exceeds the maximum allowed size");
        assertThat(json.get("path").asString()).isEqualTo("/api/v1/twin/entities");
        assertThat(json.get("fieldErrors").isNull()).isTrue();
        assertThat(response.getContentAsString()).doesNotContain("x".repeat(64));
    }

    @Test
    void payloadWithinLimitSucceeds() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, null);
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/twin/entities");
        request.setContent("hello".getBytes(StandardCharsets.UTF_8));
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingChain chain = new RecordingChain();

        filter.doFilter(request, response, chain);

        assertThat(chain.invoked).isTrue();
        assertThat(new String(chain.readBody, StandardCharsets.UTF_8)).isEqualTo("hello");
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void payloadExactlyAtLimitSucceeds() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, null);
        ChunkedRequest request = new ChunkedRequest(bytes((int) MAX));
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingChain chain = new RecordingChain();

        filter.doFilter(request, response, chain);

        assertThat(chain.invoked).isTrue();
        assertThat(chain.readBody).hasSize((int) MAX);
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void contentLengthOverLimitReturns413WithoutReadingBody() throws Exception {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, registry);
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingChain chain = new RecordingChain();

        filter.doFilter(new OversizedDeclaredRequest(), response, chain);

        assertThat(chain.invoked).isFalse();
        assertPayloadTooLarge(response);
        assertThat(registry.get("systivex.http.payload_too_large").counter().count()).isEqualTo(1.0d);
    }

    @Test
    void chunkedStreamOverLimitReturns413() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, null);
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingChain chain = new RecordingChain();

        filter.doFilter(new ChunkedRequest(bytes((int) MAX + 1)), response, chain);

        assertThat(chain.invoked).isTrue();
        assertPayloadTooLarge(response);
    }

    @Test
    void nonApiPathIsUnaffected() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, null);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/actuator/health");
        request.setContent(bytes((int) MAX + 500));
        MockHttpServletResponse response = new MockHttpServletResponse();
        RecordingChain chain = new RecordingChain();

        filter.doFilter(request, response, chain);

        assertThat(chain.invoked).isTrue();
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void handlerUnwrapsJacksonWrappedPayloadTooLargeTo413() throws Exception {
        RestExceptionHandler handler = new RestExceptionHandler();
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/twin/entities");
        MockHttpServletResponse response = new MockHttpServletResponse();

        ErrorResponse body = handler.handleNotReadable(
                new HttpMessageNotReadableException(
                        "wrapped", new PayloadTooLargeException(), new MockHttpInputMessage(new byte[0])),
                request, response);

        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(body.status()).isEqualTo(413);
        assertThat(body.error()).isEqualTo("Payload Too Large");
        assertThat(body.message()).isEqualTo("Request body exceeds the maximum allowed size");
        assertThat(body.path()).isEqualTo("/api/v1/twin/entities");
        assertThat(body.fieldErrors()).isNull();
    }

    @Test
    void handlerKeepsOtherNotReadableFailuresAs400() throws Exception {
        RestExceptionHandler handler = new RestExceptionHandler();
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/twin/entities");
        MockHttpServletResponse response = new MockHttpServletResponse();

        ErrorResponse body = handler.handleNotReadable(
                new HttpMessageNotReadableException(
                        "bad json", new java.io.IOException("parse failed"),
                        new MockHttpInputMessage(new byte[0])),
                request, response);

        assertThat(response.getStatus()).isEqualTo(400);
        assertThat(body.status()).isEqualTo(400);
        assertThat(body.message()).isEqualTo("bad json");
    }

    @Test
    void handlerDirectPayloadTooLargeIs413() throws Exception {
        RestExceptionHandler handler = new RestExceptionHandler();
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/twin/entities");
        MockHttpServletResponse response = new MockHttpServletResponse();

        ErrorResponse body = handler.handlePayloadTooLarge(
                new PayloadTooLargeException(), request, response);

        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(body.status()).isEqualTo(413);
        assertThat(body.error()).isEqualTo("Payload Too Large");
    }

    @Test
    void readerOverLimitReturns413AndCountsExactlyOnce() throws Exception {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, registry);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain readerChain = (req, res) -> {
            // Reader-based consumer: must go through the same counting stream.
            try (var reader = ((HttpServletRequest) req).getReader()) {
                char[] buffer = new char[64];
                while (reader.read(buffer) != -1) {
                    // drain
                }
            }
        };

        filter.doFilter(new ChunkedRequest(bytes((int) MAX + 1)), response, readerChain);

        assertPayloadTooLarge(response);
        assertThat(registry.get("systivex.http.payload_too_large").counter().count())
                .isEqualTo(1.0d);
    }

    @Test
    void jacksonWrappedPayloadTooLargeCountsExactlyOnceAcrossFilterAndHandler() throws Exception {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, registry);
        RestExceptionHandler handler = new RestExceptionHandler();
        MockHttpServletRequest request =
                new MockHttpServletRequest("POST", "/api/v1/twin/entities");
        MockHttpServletResponse response = new MockHttpServletResponse();
        // Simulate the real MVC flow in one chain: Jackson (here: a stream
        // drain) hits the cap, the converter wraps the IOException in
        // HttpMessageNotReadableException, and the advice answers 413 inside
        // DispatcherServlet so the exception never reaches the filter catch.
        // The stream throw site must have counted exactly once, and neither
        // the (unreached) filter catch nor the handler may count again.
        FilterChain jacksonLikeChain = (req, res) -> {
            try {
                var in = ((HttpServletRequest) req).getInputStream();
                byte[] buffer = new byte[64];
                while (in.read(buffer) != -1) {
                    // drain as a parser would
                }
            } catch (PayloadTooLargeException ex) {
                var wrapped = new HttpMessageNotReadableException(
                        "wrapped", ex, new MockHttpInputMessage(new byte[0]));
                ErrorResponse body = handler.handleNotReadable(
                        wrapped, (HttpServletRequest) req, (MockHttpServletResponse) res);
                assertThat(body.status()).isEqualTo(413);
            }
        };

        filter.doFilter(new ChunkedRequest(bytes((int) MAX + 1)), response, jacksonLikeChain);

        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(registry.get("systivex.http.payload_too_large").counter().count())
                .isEqualTo(1.0d);
    }

    @Test
    void mockMvcWithinLimitSucceedsAndOverLimitIs413() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(MAX, null);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new EchoController())
                .setControllerAdvice(new RestExceptionHandler())
                .addFilter(filter, "/*")
                .build();

        mockMvc.perform(post("/api/test/echo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"a\":1}"))
                .andExpect(status().isOk())
                .andExpect(content().string("len:7"));

        mockMvc.perform(post("/api/test/echo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(bytes((int) MAX + 1)))
                .andExpect(status().is(413))
                .andExpect(jsonPath("$.status").value(413))
                .andExpect(jsonPath("$.error").value("Payload Too Large"))
                .andExpect(jsonPath(
                                "$.message")
                        .value("Request body exceeds the maximum allowed size"))
                .andExpect(jsonPath("$.path").value("/api/test/echo"))
                .andExpect(jsonPath("$.fieldErrors").value(nullValue()));
    }
}
