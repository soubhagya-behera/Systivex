package com.soubhagya.systivex.telemetry;

import java.util.Map;
import java.util.Set;

/**
 * Strict allowlist for Phase 6 telemetry ingestion.
 *
 * <p>Pinned to the metric families the repository actually instruments
 * (verified against the target-service sources):
 *
 * <ul>
 *   <li>order-service {@code CheckoutService}: {@code checkout.success},
 *       {@code checkout.failure}; order-service {@code IdempotentCheckoutService}
 *       (D45, admitted by D50): {@code checkout.idempotent.replay},
 *       {@code checkout.idempotent.conflict}
 *   <li>inventory-service {@code InventoryReservationService}:
 *       {@code inventory.reservation.success},
 *       {@code inventory.reservation.rejected}
 *   <li>payment-service {@code PaymentAuthorizationService}:
 *       {@code payment.authorization.success},
 *       {@code payment.authorization.declined}
 *   <li>gateway-service: no business counters (health only)
 * </ul>
 *
 * <p>Micrometer exposes these tag-free counters on
 * {@code /actuator/prometheus} with dots converted to underscores and a
 * {@code _total} suffix (proven by each service's
 * {@code ObservabilityTest}). Any other business-flavoured family, any
 * label set on an allowlisted family, and any payload-bearing content is
 * rejected fail-closed by the parser — never stored.
 */
public final class AllowedCounters {

    /** Prometheus exposition name to logical counter name. */
    static final Map<String, String> PROMETHEUS_TO_LOGICAL =
            Map.of(
                    "checkout_success_total", "checkout.success",
                    "checkout_failure_total", "checkout.failure",
                    "inventory_reservation_success_total", "inventory.reservation.success",
                    "inventory_reservation_rejected_total", "inventory.reservation.rejected",
                    "payment_authorization_success_total", "payment.authorization.success",
                    "payment_authorization_declined_total", "payment.authorization.declined",
                    "checkout_idempotent_replay_total", "checkout.idempotent.replay",
                    "checkout_idempotent_conflict_total", "checkout.idempotent.conflict");

    /**
     * Logical counter families each known service may report. Families
     * outside a service's set are ignored for that service (cross-talk is
     * never attributed). A service short name missing from this map is an
     * unknown service mapping and fails the run.
     */
    static final Map<String, Set<String>> SERVICE_FAMILIES =
            Map.of(
                    "order-service",
                            Set.of(
                                    "checkout.success",
                                    "checkout.failure",
                                    "checkout.idempotent.replay",
                                    "checkout.idempotent.conflict"),
                    "inventory-service",
                            Set.of("inventory.reservation.success", "inventory.reservation.rejected"),
                    "payment-service",
                            Set.of(
                                    "payment.authorization.success",
                                    "payment.authorization.declined"),
                    "gateway-service", Set.of());

    /**
     * D55 discard-only Micrometer Observation timer samples, per service.
     * These exact Prometheus sample names are validated by the parser and
     * then discarded — never admitted as counters and never persisted
     * anywhere. Matching is exact full-name equality against the
     * originating service's set only: the same name under any other
     * service is not in that service's set and fails closed in the
     * parser. Gateway-service legitimately exposes no business timers.
     * This table admits no counter and changes no {@link #SERVICE_FAMILIES}
     * entry.
     */
    static final Map<String, Set<String>> SERVICE_TIMER_SAMPLES =
            Map.of(
                    "order-service",
                            Set.of(
                                    "checkout_seconds_count",
                                    "checkout_seconds_sum",
                                    "checkout_seconds_max",
                                    "checkout_active_seconds_count",
                                    "checkout_active_seconds_sum",
                                    "checkout_active_seconds_max"),
                    "inventory-service",
                            Set.of(
                                    "inventory_reservation_seconds_count",
                                    "inventory_reservation_seconds_sum",
                                    "inventory_reservation_seconds_max",
                                    "inventory_reservation_active_seconds_count",
                                    "inventory_reservation_active_seconds_sum",
                                    "inventory_reservation_active_seconds_max"),
                    "payment-service",
                            Set.of(
                                    "payment_authorization_seconds_count",
                                    "payment_authorization_seconds_sum",
                                    "payment_authorization_seconds_max",
                                    "payment_authorization_active_seconds_count",
                                    "payment_authorization_active_seconds_sum",
                                    "payment_authorization_active_seconds_max"),
                    "gateway-service", Set.of());

    /**
     * Whether {@code sampleName} is a D55 discard-only timer sample for
     * exactly {@code serviceShortName} (exact-name, service-scoped).
     */
    static boolean isDiscardOnlyTimerSample(String serviceShortName, String sampleName) {
        if (serviceShortName == null || sampleName == null) {
            return false;
        }
        return SERVICE_TIMER_SAMPLES.getOrDefault(serviceShortName, Set.of()).contains(sampleName);
    }

    /**
     * Substrings marking a metric family as business-flavoured. A scraped
     * family containing one of these that is not in the allowlist above is
     * an unsupported metric family and fails the run — it must be reviewed
     * and allowlisted explicitly before ingestion, never absorbed silently.
     */
    static final Set<String> BUSINESS_KEYWORDS =
            Set.of("checkout", "reservation", "authorization", "payment");

    private AllowedCounters() {}
}
