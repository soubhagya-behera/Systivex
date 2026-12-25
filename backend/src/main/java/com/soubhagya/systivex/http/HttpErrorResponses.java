package com.soubhagya.systivex.http;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;

/**
 * Writes the fixed safe {@code ErrorResponse} JSON used by the D53 hardening
 * filters, following the manual-JSON pattern of the 401/403 handlers in
 * {@code SecurityConfig}: fixed message, request path only, no echoed body,
 * token, or header values, {@code fieldErrors:null}.
 */
final class HttpErrorResponses {

    static final String PAYLOAD_TOO_LARGE_MESSAGE = "Request body exceeds the maximum allowed size";
    static final String RATE_LIMIT_MESSAGE = "Rate limit exceeded; retry later";

    private HttpErrorResponses() {
    }

    static void writePayloadTooLarge(HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        write(response, HttpStatus.PAYLOAD_TOO_LARGE, PAYLOAD_TOO_LARGE_MESSAGE, path(request));
    }

    static void writeRateLimited(
            HttpServletRequest request, HttpServletResponse response, long retryAfterSeconds)
            throws IOException {
        response.setHeader("Retry-After", Long.toString(Math.max(1L, retryAfterSeconds)));
        write(response, HttpStatus.TOO_MANY_REQUESTS, RATE_LIMIT_MESSAGE, path(request));
    }

    static void write(HttpServletResponse response, HttpStatus status, String message, String path)
            throws IOException {
        if (response.isCommitted()) {
            return;
        }
        String json = "{\"timestamp\":\"" + Instant.now() + "\""
                + ",\"status\":" + status.value()
                + ",\"error\":\"" + escape(status.getReasonPhrase()) + "\""
                + ",\"message\":\"" + escape(message) + "\""
                + ",\"path\":\"" + escape(path) + "\""
                + ",\"fieldErrors\":null}";
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.getWriter().write(json);
    }

    static String path(HttpServletRequest request) {
        if (request == null) {
            return "";
        }
        String uri = request.getRequestURI();
        return uri == null ? "" : uri;
    }

    static boolean isApiPath(HttpServletRequest request) {
        String uri = path(request);
        String context = request.getContextPath();
        if (context != null && !context.isEmpty() && uri.startsWith(context)) {
            uri = uri.substring(context.length());
        }
        return uri.equals("/api") || uri.startsWith("/api/");
    }

    static String escape(String value) {
        if (value == null) {
            return "";
        }
        StringBuilder out = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '\\' -> out.append("\\\\");
                case '"' -> out.append("\\\"");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20) {
                        out.append(String.format("\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
                }
            }
        }
        return out.toString();
    }
}
