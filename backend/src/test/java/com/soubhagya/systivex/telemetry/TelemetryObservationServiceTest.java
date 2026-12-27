package com.soubhagya.systivex.telemetry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.soubhagya.systivex.intelligence.ImpactAnalysisService;
import com.soubhagya.systivex.intelligence.ImpactResponse;
import com.soubhagya.systivex.observation.OwnershipConflictException;
import com.soubhagya.systivex.observation.TwinSyncService;
import com.soubhagya.systivex.twin.AbstractPostgresIntegrationTest;
import com.soubhagya.systivex.twin.api.CreateSystemEntityRequest;
import com.soubhagya.systivex.twin.model.SystemEntity;
import com.soubhagya.systivex.twin.model.SystemEntityType;
import com.soubhagya.systivex.twin.repository.SystemEntityRepository;
import com.soubhagya.systivex.twin.repository.SystemRelationshipRepository;
import com.soubhagya.systivex.twin.service.TwinService;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * Transactional behaviour of telemetry observation against throwaway
 * PostgreSQL: successful annotation, idempotency/timestamp contract,
 * manual-row preservation, unknown mappings, privacy rollback, and Phase
 * 5 impact stability. Uses a fake in-memory source — no live collector.
 */
@SpringBootTest
class TelemetryObservationServiceTest extends AbstractPostgresIntegrationTest {

    private static final String ORDER_ITEMS = "target-table:inventory_db.inventory_items";

    @Autowired private TwinSyncService syncService;
    @Autowired private TwinService twinService;
    @Autowired private SystemEntityRepository entities;
    @Autowired private SystemRelationshipRepository relationships;
    @Autowired private ImpactAnalysisService impactService;
    @Autowired private TelemetryFactWriter factWriter;

    private Path realRoot;
    private final Map<Integer, TelemetrySource.Snapshot> snapshots = new HashMap<>();

    private TelemetryObservationService service() {
        return new TelemetryObservationService(entities, port -> snapshots.get(port), factWriter);
    }

    @BeforeEach
    void setUp() {
        realRoot = Path.of("").toAbsolutePath().resolve("target-services");
        org.junit.jupiter.api.Assumptions.assumeTrue(
                Files.isDirectory(realRoot), "real target-services tree not present");
        relationships.deleteAll();
        entities.deleteAll();
        snapshots.clear();
        snapshots.put(8081, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}", "http_server_requests_seconds_count 9\n"));
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "checkout_success_total 2\ncheckout_failure_total 1\n"));
        snapshots.put(8083, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "payment_authorization_success_total 5\npayment_authorization_declined_total 0\n"));
        snapshots.put(8084, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "inventory_reservation_success_total 4\ninventory_reservation_rejected_total 1\n"));
        syncService.synchronize(realRoot);
    }

    @Test
    void successfulObservationAnnotatesManagedServices() {
        ObservationReceipt receipt = service().observe();

        assertThat(receipt.servicesProcessed()).isEqualTo(4);
        assertThat(receipt.factsUpdated()).isEqualTo(4);
        assertThat(receipt.factsUnchanged()).isZero();
        assertThat(receipt.observedAt()).isNotNull();
        assertThat(receipt.note()).contains("never inferred");

        SystemEntity order =
                entities.findByExternalRef("target-service:order-service").orElseThrow();
        assertThat(order.getMetadata()).containsKey(TelemetryConnector.RUNTIME_KEY);
        assertThat(order.getMetadata()).containsEntry("managedBy", "repository-connector");
        assertThat(order.getMetadata()).containsKey("port");

        ServiceObservation orderObs = serviceObservation(receipt, "target-service:order-service");
        assertThat(orderObs.healthAvailable()).isTrue();
        assertThat(orderObs.healthStatus()).isEqualTo("UP");
        assertThat(orderObs.counters())
                .containsEntry("checkout.success", 2L)
                .containsEntry("checkout.failure", 1L);
        assertThat(orderObs.factsChanged()).isTrue();

        ServiceObservation gatewayObs =
                serviceObservation(receipt, "target-service:gateway-service");
        assertThat(gatewayObs.counters()).isEmpty();
        assertThat(gatewayObs.limitations()).anyMatch(l -> l.contains("health only"));
    }

    @Test
    void repeatObservationWithIdenticalFactsReportsUnchangedButRefreshesTimestamp() {
        ObservationReceipt first = service().observe();
        ObservationReceipt second = service().observe();

        assertThat(second.factsUpdated()).isZero();
        assertThat(second.factsUnchanged()).isEqualTo(4);
        assertThat(second.observedAt()).isAfterOrEqualTo(first.observedAt());
        // Staleness is never hidden: the stored timestamp advances with the run.
        SystemEntity order =
                entities.findByExternalRef("target-service:order-service").orElseThrow();
        assertThat(storedObservedAt(order)).isEqualTo(second.observedAt().toString());
    }

    @Test
    void changedCountersReportUpdated() {
        service().observe();
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "checkout_success_total 3\ncheckout_failure_total 1\n"));

        ObservationReceipt second = service().observe();

        assertThat(second.factsUpdated()).isEqualTo(1);
        assertThat(second.factsUnchanged()).isEqualTo(3);
        assertThat(serviceObservation(second, "target-service:order-service").factsChanged())
                .isTrue();
    }

    @Test
    void unavailableServiceIsRecordedWithLimitations() {
        snapshots.put(8084, new TelemetrySource.Snapshot(null, null));

        ObservationReceipt receipt = service().observe();

        assertThat(receipt.servicesProcessed()).isEqualTo(4);
        ServiceObservation inventory =
                serviceObservation(receipt, "target-service:inventory-service");
        assertThat(inventory.healthAvailable()).isFalse();
        assertThat(inventory.counters()).isEmpty();
        assertThat(inventory.limitations()).isNotEmpty();
        // Missing evidence is never inferred as values.
        SystemEntity entity =
                entities.findByExternalRef("target-service:inventory-service").orElseThrow();
        assertThat(storedCounters(entity)).isEmpty();
    }

    @Test
    void absentCounterFamiliesAreNotInferredAsZero() {
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}", "checkout_success_total 2\n"));

        ObservationReceipt receipt = service().observe();

        ServiceObservation order = serviceObservation(receipt, "target-service:order-service");
        assertThat(order.counters()).containsOnlyKeys("checkout.success");
        assertThat(order.limitations()).anyMatch(l -> l.contains("checkout.failure"));
    }

    @Test
    void d45CountersPersistForOrderServiceOnly() {
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "checkout_success_total 2\ncheckout_failure_total 1\n"
                        + "checkout_idempotent_replay_total 3\n"
                        + "checkout_idempotent_conflict_total 0\n"));
        // Cross-talk: D45 families in other services' expositions are parsed
        // but never attributed to or persisted for those services (D50 §C).
        snapshots.put(8084, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "inventory_reservation_success_total 4\ninventory_reservation_rejected_total 1\n"
                        + "checkout_idempotent_replay_total 9\n"
                        + "checkout_idempotent_conflict_total 9\n"));
        snapshots.put(8081, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "http_server_requests_seconds_count 9\ncheckout_idempotent_replay_total 5\n"));

        ObservationReceipt receipt = service().observe();

        ServiceObservation order = serviceObservation(receipt, "target-service:order-service");
        assertThat(order.counters())
                .containsEntry("checkout.idempotent.replay", 3L)
                .containsEntry("checkout.idempotent.conflict", 0L);
        assertThat(order.limitations())
                .noneMatch(l -> l.contains("checkout.idempotent.replay"))
                .noneMatch(l -> l.contains("checkout.idempotent.conflict"));

        // Persisted only under the existing namespaced runtime metadata.
        SystemEntity orderEntity =
                entities.findByExternalRef("target-service:order-service").orElseThrow();
        Map<String, Object> stored = storedCounters(orderEntity);
        assertThat(stored)
                .containsKeys("checkout.idempotent.replay", "checkout.idempotent.conflict");
        assertThat(((Number) stored.get("checkout.idempotent.replay")).longValue()).isEqualTo(3L);
        assertThat(((Number) stored.get("checkout.idempotent.conflict")).longValue()).isZero();

        ServiceObservation inventory =
                serviceObservation(receipt, "target-service:inventory-service");
        assertThat(inventory.counters())
                .containsOnlyKeys("inventory.reservation.success", "inventory.reservation.rejected");
        ServiceObservation gateway =
                serviceObservation(receipt, "target-service:gateway-service");
        assertThat(gateway.counters()).isEmpty();

        // Entity/relationship invariance under the extended allowlist.
        assertThat(entities.count()).isEqualTo(15);
        assertThat(relationships.count()).isEqualTo(18);
    }

    @Test
    void absentD45CountersAreReportedAsLimitationsNotZero() {
        // Default order snapshot (8082) exposes no D45 families.
        ObservationReceipt receipt = service().observe();

        ServiceObservation order = serviceObservation(receipt, "target-service:order-service");
        assertThat(order.counters())
                .doesNotContainKey("checkout.idempotent.replay")
                .doesNotContainKey("checkout.idempotent.conflict");
        assertThat(order.limitations())
                .anyMatch(l -> l.contains("checkout.idempotent.replay"))
                .anyMatch(l -> l.contains("checkout.idempotent.conflict"));
    }

    @Test
    void privacyLabelKeyViolationRollsBackWholeRun() {
        snapshots.put(8083, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "payment_authorization_success_total 5\nhttp_requests{productId=\"p-1\"} 1\n"));

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("privacy");

        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();
    }

    @Test
    void manualRowsArePreserved() {
        twinService.createEntity(
                new CreateSystemEntityRequest(
                        SystemEntityType.SERVICE,
                        "hand-drawn",
                        "manual:hand-drawn",
                        "dev",
                        Map.of("owner", "operator")));

        ObservationReceipt receipt = service().observe();

        assertThat(receipt.servicesProcessed()).isEqualTo(4);
        SystemEntity manual = entities.findByExternalRef("manual:hand-drawn").orElseThrow();
        assertThat(manual.getMetadata())
                .containsEntry("owner", "operator")
                .doesNotContainKey(TelemetryConnector.RUNTIME_KEY);
    }

    @Test
    void unknownServiceMappingFailsWithoutWrites() {
        twinService.createEntity(
                new CreateSystemEntityRequest(
                        SystemEntityType.SERVICE,
                        "mystery",
                        "target-service:mystery-service",
                        "dev",
                        Map.of("managedBy", "repository-connector", "port", 8099)));

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(OwnershipConflictException.class);

        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();
    }

    @Test
    void missingPortFailsWithoutWrites() {
        SystemEntity gateway = entities.findByExternalRef("target-service:gateway-service")
                .orElseThrow();
        Map<String, Object> metadata = new HashMap<>(gateway.getMetadata());
        metadata.remove("port");
        gateway.setMetadata(metadata);
        entities.save(gateway);

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(OwnershipConflictException.class);

        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();
    }

    @Test
    void privacyViolationRollsBackWholeRun() {
        snapshots.put(8083, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "payment_authorization_success_total{outcome=\"ok\"} 5\n"));

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unexpected labels");

        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();
    }

    @Test
    void emptyTwinFailsWith404() {
        relationships.deleteAll();
        entities.deleteAll();

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(
                        com.soubhagya.systivex.twin.service.EntityNotFoundException.class);
    }

    @Test
    void observationLeavesRelationshipsAndImpactSemanticsUnchanged() {
        service().observe();

        assertThat(entities.count()).isEqualTo(15);
        assertThat(relationships.count()).isEqualTo(18);

        ImpactResponse impact = impactService.analyze(List.of(ORDER_ITEMS), null, null);
        assertThat(impact.startedFrom()).hasSize(1);
        assertThat(impact.impacted())
                .anyMatch(e -> "target-service:inventory-service".equals(e.externalRef()));
        assertThat(impact.cycleEncountered()).isFalse();
        assertThat(impact.paths()).isNotEmpty();
    }

    @Test
    void resyncPreservesRuntimeAnnotations() {
        service().observe();
        var resync = syncService.synchronize(realRoot);

        assertThat(resync.entitiesUpdated()).isZero();
        assertThat(resync.entitiesUnchanged()).isEqualTo(15);
        SystemEntity order =
                entities.findByExternalRef("target-service:order-service").orElseThrow();
        assertThat(order.getMetadata()).containsKey(TelemetryConnector.RUNTIME_KEY);
    }

    // ---- D55: discard-only timer classification at the service seam ----

    @Test
    void d55ValidTimersAreDiscardedNeverPersistedAndIgnoredByComparison() {
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "checkout_success_total 2\ncheckout_failure_total 1\n"
                        + "checkout_idempotent_replay_total 3\n"
                        + "checkout_seconds_count{error=\"none\"} 3\n"
                        + "checkout_seconds_sum{error=\"none\"} 1.25\n"
                        + "checkout_seconds_max{error=\"none\"} 0.5\n"
                        + "checkout_active_seconds_count 2\n"
                        + "checkout_active_seconds_sum 0.75\n"
                        + "checkout_active_seconds_max 0.25\n"));
        snapshots.put(8084, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "inventory_reservation_success_total 4\ninventory_reservation_rejected_total 1\n"
                        + "inventory_reservation_seconds_count{error=\"none\"} 4\n"
                        + "inventory_reservation_seconds_sum{error=\"none\"} 2.5\n"
                        + "inventory_reservation_seconds_max{error=\"none\"} 1.5\n"
                        + "inventory_reservation_active_seconds_count 1\n"
                        + "inventory_reservation_active_seconds_sum 0.25\n"
                        + "inventory_reservation_active_seconds_max 0.25\n"));
        snapshots.put(8083, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "payment_authorization_success_total 5\npayment_authorization_declined_total 0\n"
                        + "payment_authorization_seconds_count{error=\"none\"} 5\n"
                        + "payment_authorization_seconds_sum{error=\"none\"} 3.75\n"
                        + "payment_authorization_seconds_max{error=\"boom\"} 2.25\n"
                        + "payment_authorization_active_seconds_count 0\n"
                        + "payment_authorization_active_seconds_sum 0\n"
                        + "payment_authorization_active_seconds_max 0\n"));

        ObservationReceipt receipt = service().observe();

        assertThat(receipt.factsUpdated()).isEqualTo(4);
        assertThat(receipt.factsUnchanged()).isZero();
        ServiceObservation order = serviceObservation(receipt, "target-service:order-service");
        assertThat(order.counters())
                .containsOnlyKeys(
                        "checkout.success",
                        "checkout.failure",
                        "checkout.idempotent.replay");
        assertThat(order.limitations()).noneMatch(l -> l.contains("_seconds"));
        ServiceObservation inventory =
                serviceObservation(receipt, "target-service:inventory-service");
        assertThat(inventory.counters())
                .containsOnlyKeys("inventory.reservation.success", "inventory.reservation.rejected");
        assertThat(inventory.limitations()).noneMatch(l -> l.contains("_seconds"));
        ServiceObservation payment =
                serviceObservation(receipt, "target-service:payment-service");
        assertThat(payment.counters())
                .containsOnlyKeys(
                        "payment.authorization.success", "payment.authorization.declined");
        assertThat(payment.limitations()).noneMatch(l -> l.contains("_seconds"));

        // Persisted runtime metadata holds only admitted counters — no
        // timer keys or values anywhere in the stored metadata.
        for (String ref : List.of(
                "target-service:order-service",
                "target-service:inventory-service",
                "target-service:payment-service",
                "target-service:gateway-service")) {
            SystemEntity entity = entities.findByExternalRef(ref).orElseThrow();
            Object runtime = entity.getMetadata().get(TelemetryConnector.RUNTIME_KEY);
            assertThat(String.valueOf(runtime)).doesNotContain("_seconds");
        }
        assertThat(entities.count()).isEqualTo(15);
        assertThat(relationships.count()).isEqualTo(18);

        // Changing only timer values must not register as changed facts:
        // discarded timers never enter the comparison.
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "checkout_success_total 2\ncheckout_failure_total 1\n"
                        + "checkout_idempotent_replay_total 3\n"
                        + "checkout_seconds_count{error=\"none\"} 99\n"
                        + "checkout_seconds_sum{error=\"none\"} 42.5\n"
                        + "checkout_seconds_max{error=\"none\"} 9.5\n"
                        + "checkout_active_seconds_count 7\n"
                        + "checkout_active_seconds_sum 3.25\n"
                        + "checkout_active_seconds_max 1.25\n"));
        ObservationReceipt second = service().observe();
        assertThat(second.factsUpdated()).isZero();
        assertThat(second.factsUnchanged()).isEqualTo(4);
    }

    @Test
    void d55WrongServiceTimerRollsBackWholeRun() {
        // Order-service's timer inside payment-service's exposition.
        snapshots.put(8083, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "payment_authorization_success_total 5\n"
                        + "checkout_seconds_count{error=\"none\"} 1\n"));

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unsupported metric family");
        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();

        // Any business timer from gateway-service (health only) also fails.
        snapshots.put(8083, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "payment_authorization_success_total 5\npayment_authorization_declined_total 0\n"));
        snapshots.put(8081, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "http_server_requests_seconds_count 9\n"
                        + "payment_authorization_seconds_count{error=\"none\"} 1\n"));

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unsupported metric family");
        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();
    }

    @Test
    void d55InvalidTimerShapeRollsBackWithoutWrites() {
        // Active timer carrying a label pair.
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "checkout_success_total 2\ncheckout_active_seconds_count{error=\"none\"} 1\n"));

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unexpected labels on timer sample");
        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();

        // Fractional _count token (token-exact integrality, D55 §C.2).
        snapshots.put(8082, new TelemetrySource.Snapshot(
                "{\"status\":\"UP\"}",
                "checkout_success_total 2\n"
                        + "checkout_seconds_count{error=\"none\"} 2.9999999999999999\n"));

        assertThatThrownBy(() -> service().observe())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Non-integral timer count");
        assertThat(entities.findAll())
                .filteredOn(e -> e.getMetadata().containsKey(TelemetryConnector.RUNTIME_KEY))
                .isEmpty();
    }

    private static ServiceObservation serviceObservation(
            ObservationReceipt receipt, String externalRef) {
        return receipt.services().stream()
                .filter(s -> externalRef.equals(s.externalRef()))
                .findFirst()
                .orElseThrow(() -> new AssertionError("missing observation for " + externalRef));
    }

    @SuppressWarnings("unchecked")
    private static String storedObservedAt(SystemEntity entity) {
        Map<String, Object> runtime =
                (Map<String, Object>) entity.getMetadata().get(TelemetryConnector.RUNTIME_KEY);
        return String.valueOf(runtime.get("observedAt"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> storedCounters(SystemEntity entity) {
        Map<String, Object> runtime =
                (Map<String, Object>) entity.getMetadata().get(TelemetryConnector.RUNTIME_KEY);
        return (Map<String, Object>) runtime.get("counters");
    }
}
