
package com.soubhagya.systivex.telemetry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class RestTelemetrySourceTest {

    @Test
    void fetchesHealthAndMetricsFromLoopbackEndpoints() throws IOException {
        List<String> requestedPaths = new ArrayList<>();

        HttpServer server = HttpServer.create(
                new InetSocketAddress("127.0.0.1", 0), 0);

        server.createContext("/", exchange -> {
            requestedPaths.add(exchange.getRequestURI().getPath());

            String body = switch (exchange.getRequestURI().getPath()) {
                case "/actuator/health" -> "{\"status\":\"UP\"}";
                case "/actuator/prometheus" -> "http_requests_total 7\n";
                default -> "";
            };

            byte[] response = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, response.length);

            try (var output = exchange.getResponseBody()) {
                output.write(response);
            }
        });

        try {
            server.start();

            TelemetrySource.Snapshot snapshot =
                    new RestTelemetrySource().fetch(server.getAddress().getPort());

            assertThat(snapshot.healthBody())
                    .isEqualTo("{\"status\":\"UP\"}");
            assertThat(snapshot.metricsBody())
                    .isEqualTo("http_requests_total 7\n");

            // Verify the exact request order.
            assertThat(requestedPaths)
                    .containsExactly(
                            "/actuator/health",
                            "/actuator/prometheus");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsPortsOutsideValidRange() {
        RestTelemetrySource source = new RestTelemetrySource();

        assertThatThrownBy(() -> source.fetch(-1))
                .isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> source.fetch(0))
                .isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> source.fetch(65536))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void returnsNullForFailedHttpResponseAndPreservesSuccessfulResponse()
            throws IOException {

        List<String> requestedPaths = new ArrayList<>();

        HttpServer server = HttpServer.create(
                new InetSocketAddress("127.0.0.1", 0), 0);

        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            requestedPaths.add(path);

            int status;
            String body;

            if ("/actuator/health".equals(path)) {
                status = 500;
                body = "{\"status\":\"DOWN\"}";
            } else {
                status = 200;
                body = "http_requests_total 7\n";
            }

            byte[] response = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, response.length);

            try (var output = exchange.getResponseBody()) {
                output.write(response);
            }
        });

        try {
            server.start();

            TelemetrySource.Snapshot snapshot =
                    new RestTelemetrySource().fetch(server.getAddress().getPort());

            // The failed HTTP 500 response must not expose its response body.
            assertThat(snapshot.healthBody()).isNull();

            // The successful Prometheus response must still be available.
            assertThat(snapshot.metricsBody())
                    .isEqualTo("http_requests_total 7\n");

            assertThat(requestedPaths)
                    .containsExactly(
                            "/actuator/health",
                            "/actuator/prometheus");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void returnsUnavailableSnapshotWhenConnectionFails() throws IOException {
        int port;

        // Reserve an ephemeral loopback port, then release it.
        // No HTTP server is started on this port.
        try (ServerSocket socket = new ServerSocket()) {
            socket.bind(new InetSocketAddress("127.0.0.1", 0));
            port = socket.getLocalPort();
        }

        TelemetrySource.Snapshot snapshot =
                new RestTelemetrySource().fetch(port);

        assertThat(snapshot.healthBody()).isNull();
        assertThat(snapshot.metricsBody()).isNull();
    }
}
