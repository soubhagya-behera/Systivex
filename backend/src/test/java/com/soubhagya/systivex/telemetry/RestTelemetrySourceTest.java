
package com.soubhagya.systivex.telemetry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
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

            assertThat(snapshot.healthBody()).isEqualTo("{\"status\":\"UP\"}");
            assertThat(snapshot.metricsBody()).isEqualTo("http_requests_total 7\n");
            assertThat(requestedPaths)
                    .containsExactlyInAnyOrder(
                            "/actuator/health",
                            "/actuator/prometheus");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsPortsOutsideValidRange() {
        RestTelemetrySource source = new RestTelemetrySource();

        assertThatThrownBy(() -> source.fetch(0))
                .isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> source.fetch(65536))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void returnsUnavailableSnapshotWhenServerIsNotReachable() throws IOException {
        HttpServer server = HttpServer.create(
                new InetSocketAddress("127.0.0.1", 0), 0);
        int port = server.getAddress().getPort();

        TelemetrySource.Snapshot snapshot =
                new RestTelemetrySource().fetch(port);

        assertThat(snapshot.healthBody()).isNull();
        assertThat(snapshot.metricsBody()).isNull();
    }
}
