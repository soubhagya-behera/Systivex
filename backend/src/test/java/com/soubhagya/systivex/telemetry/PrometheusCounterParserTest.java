package com.soubhagya.systivex.telemetry;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * Pure unit tests for the Prometheus exposition parser: allowlisted
 * parsing, unknown-family handling, label/cardinality guards, malformed
 * values, privacy deny-list, bounds, and determinism.
 */
class PrometheusCounterParserTest {

    private static final String VALID_ORDER =
            """
            # HELP checkout_success_total business counter
            # TYPE checkout_success_total counter
            checkout_success_total 3.0
            checkout_failure_total 1
            http_server_requests_seconds_count 42
            jvm_memory_used_bytes 1.0E9
            """;

    @Test
    void validExpositionParsesAllowlistedFamilies() {
        Map<String, Long> parsed = PrometheusCounterParser.parse(VALID_ORDER);

        assertThat(parsed)
                .containsEntry("checkout.success", 3L)
                .containsEntry("checkout.failure", 1L);
        assertThat(parsed).doesNotContainKey("http_server_requests_seconds_count");
    }

    @Test
    void allSixFamiliesParse() {
        String body =
                """
                checkout_success_total 1
                checkout_failure_total 2
                inventory_reservation_success_total 4
                inventory_reservation_rejected_total 0
                payment_authorization_success_total 7
                payment_authorization_declined_total 9
                """;

        Map<String, Long> parsed = PrometheusCounterParser.parse(body);

        assertThat(parsed).hasSize(6);
        assertThat(parsed.get("payment.authorization.declined")).isEqualTo(9L);
    }

    @Test
    void unknownNonBusinessFamiliesAreIgnored() {
        String body =
                """
                http_server_requests_seconds_count 5
                process_cpu_usage 0.1
                checkout_success_total 2
                """;

        Map<String, Long> parsed = PrometheusCounterParser.parse(body);

        assertThat(parsed).containsOnlyKeys("checkout.success");
    }

    @Test
    void unknownBusinessFamilyFailsClosed() {
        String body = "checkout_custom_total 5\ncheckout_success_total 1\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unsupported metric family");
    }

    @Test
    void labelsOnAllowlistedCounterFailClosed() {
        String body = "checkout_success_total{outcome=\"ok\"} 5\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unexpected labels");
    }

    @Test
    void emptyBodyFails() {
        assertThatThrownBy(() -> PrometheusCounterParser.parse("   "))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void negativeValueFails() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse("checkout_success_total -1\n"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void nonIntegralValueFails() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse("checkout_success_total 1.5\n"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void nanValueFails() {
        assertThatThrownBy(() -> PrometheusCounterParser.parse("checkout_success_total NaN\n"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void conflictingDuplicatesFail() {
        String body = "checkout_success_total 1\ncheckout_success_total 2\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Conflicting duplicate");
    }

    @Test
    void identicalDuplicatesAreAccepted() {
        String body = "checkout_success_total 1\ncheckout_success_total 1\n";

        assertThat(PrometheusCounterParser.parse(body))
                .containsEntry("checkout.success", 1L);
    }

    @Test
    void privacySensitiveContentFailsClosed() {
        String body = "checkout_success_total 1\n# customer CUST-1001 leaked\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("privacy");
    }

    @Test
    void passwordInPayloadFailsClosed() {
        String body = "checkout_success_total 1\n# password=secret\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void oversizedPayloadFails() {
        String body = "checkout_success_total 1\n" + "x".repeat(PrometheusCounterParser.MAX_CHARS);

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void parsingIsDeterministic() {
        assertThat(PrometheusCounterParser.parse(VALID_ORDER))
                .isEqualTo(PrometheusCounterParser.parse(VALID_ORDER));
    }

    @Test
    void payloadOfExactlyMaxCharsIsAccepted() {
        String body = expositionOfSize(PrometheusCounterParser.MAX_CHARS);

        assertThat(body).hasSize(PrometheusCounterParser.MAX_CHARS);
        assertThat(PrometheusCounterParser.parse(body)).containsEntry("checkout.success", 1L);
    }

    @Test
    void payloadOfMaxCharsPlusOneIsRejected() {
        String body = expositionOfSize(PrometheusCounterParser.MAX_CHARS + 1);

        assertThat(body).hasSize(PrometheusCounterParser.MAX_CHARS + 1);
        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining(
                        "exceeds " + PrometheusCounterParser.MAX_CHARS + " characters");
    }

    @Test
    void sampleCountOfExactlyMaxLinesIsAccepted() {
        String body = expositionWithSamples(PrometheusCounterParser.MAX_LINES);

        assertThat(body.length()).isLessThan(PrometheusCounterParser.MAX_CHARS);
        assertThat(PrometheusCounterParser.parse(body)).containsEntry("checkout.success", 1L);
    }

    @Test
    void sampleCountOfMaxLinesPlusOneIsRejected() {
        String body = expositionWithSamples(PrometheusCounterParser.MAX_LINES + 1);

        assertThat(body.length()).isLessThan(PrometheusCounterParser.MAX_CHARS);
        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining(
                        "exceeds " + PrometheusCounterParser.MAX_LINES + " samples");
    }

    @Test
    void blankAndCommentLinesDoNotCountTowardsTheSampleLimit() {
        StringBuilder body = new StringBuilder();
        for (int i = 0; i < PrometheusCounterParser.MAX_LINES; i++) {
            body.append("checkout_success_total 1\n");
        }
        body.append("#\n\n");

        assertThat(body.length()).isLessThan(PrometheusCounterParser.MAX_CHARS);
        assertThat(PrometheusCounterParser.parse(body.toString()))
                .containsEntry("checkout.success", 1L);
    }

    @Test
    void timestampedSampleIsParsed() {
        Map<String, Long> parsed =
                PrometheusCounterParser.parse("checkout_success_total 7 1700000000000\n");

        assertThat(parsed).containsEntry("checkout.success", 7L);
    }

    @Test
    void timestampedSampleWithEpochZeroIsParsed() {
        Map<String, Long> parsed = PrometheusCounterParser.parse("checkout_failure_total 2 0\n");

        assertThat(parsed).containsEntry("checkout.failure", 2L);
    }

    @Test
    void blankAndCommentLinesAreIgnored() {
        String body =
                "# HELP checkout_success_total business counter\n"
                        + "# TYPE checkout_success_total counter\n"
                        + "\n"
                        + "   \n"
                        + "\t\n"
                        + "checkout_success_total 3\n"
                        + "# trailing comment\n";

        Map<String, Long> parsed = PrometheusCounterParser.parse(body);

        assertThat(parsed).containsOnlyKeys("checkout.success");
        assertThat(parsed.get("checkout.success")).isEqualTo(3L);
    }

    @Test
    void unrelatedMetricFamiliesAreIgnored() {
        String body =
                """
                jvm_memory_used_bytes 1.0E9
                node_cpu_seconds_total 0.5
                tomcat_sessions_active_current_sessions 4
                hikaricp_connections_pending 2
                system_cpu_usage 0.2
                checkout_success_total 8
                """;

        Map<String, Long> parsed = PrometheusCounterParser.parse(body);

        assertThat(parsed).containsOnlyKeys("checkout.success");
        assertThat(parsed.get("checkout.success")).isEqualTo(8L);
    }

    @Test
    void infinityValueIsRejected() {
        String body = "checkout_success_total Infinity\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Invalid counter value");
    }

    @Test
    void negativeInfinityValueIsRejected() {
        String body = "checkout_success_total -Infinity\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Invalid counter value");
    }

    @Test
    void malformedNumericValueIsRejected() {
        assertThatThrownBy(() -> PrometheusCounterParser.parse("checkout_success_total abc\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed counter value");
    }

    @Test
    void malformedDecimalValueIsRejected() {
        assertThatThrownBy(() -> PrometheusCounterParser.parse("checkout_success_total 1.2.3\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed counter value");
    }

    @Test
    void counterValueAboveSupportedRangeIsRejected() {
        String body = "checkout_success_total 9000000000000001\n";
        String scientific = "checkout_success_total 1e16\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("checkout_success_total");

        assertThatThrownBy(() -> PrometheusCounterParser.parse(scientific))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("checkout_success_total");
    }

    @Test
    void counterValueAtSupportedRangeUpperBoundIsAccepted() {
        Map<String, Long> parsed =
                PrometheusCounterParser.parse("checkout_success_total 9000000000000000\n");

        assertThat(parsed).containsEntry("checkout.success", 9000000000000000L);
    }

    // ---- D50: D45 idempotency counters + precise privacy screening ----

    @Test
    void d45CountersParseToExactLogicalNames() {
        String body =
                "checkout_success_total 2\n"
                        + "checkout_idempotent_replay_total 4\n"
                        + "checkout_idempotent_conflict_total 2\n";

        Map<String, Long> parsed = PrometheusCounterParser.parse(body);

        assertThat(parsed)
                .containsEntry("checkout.idempotent.replay", 4L)
                .containsEntry("checkout.idempotent.conflict", 2L);
    }

    @Test
    void zeroValuedD45CountersAreAcceptedWhenGenuinelyExposed() {
        String body =
                "checkout_idempotent_replay_total 0\ncheckout_idempotent_conflict_total 0.0\n";

        Map<String, Long> parsed = PrometheusCounterParser.parse(body);

        assertThat(parsed)
                .containsEntry("checkout.idempotent.replay", 0L)
                .containsEntry("checkout.idempotent.conflict", 0L);
    }

    @Test
    void labelsOnD45CountersFailClosed() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "checkout_idempotent_replay_total{outcome=\"ok\"} 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unexpected labels");
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse("checkout_idempotent_conflict_total{} 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unexpected labels");
    }

    @Test
    void unknownBusinessCheckoutFamiliesStillFailClosed() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "checkout_idempotent_other_total 1\ncheckout_success_total 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Unsupported metric family");
    }

    @Test
    void actualCustomerAndProductLabelKeysAreRejected() {
        String[] keys = {"customerId", "productId", "CUSTOMER_ID", "customer-id", "PRODUCT_ID"};
        for (String key : keys) {
            String body = "http_requests_total{" + key + "=\"some-id\"} 1\n";
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("privacy");
        }
    }

    @Test
    void sensitiveKeyAfterTrickyQuotedValueIsRejected() {
        // Comma and brace inside the quoted method value must not hide the
        // following sensitive key from the tokenizer.
        String body = "http_requests{method=\"a,b}c\",productId=\"x\"} 1\n";

        assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("privacy");
    }

    @Test
    void custAndSkuIdentifierValuesRemainRejected() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests{sku=\"SKU-5501\"} 1\ncheckout_success_total 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("privacy");
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "checkout_success_total 1\n# SKU-5501 leaked\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("privacy");
    }

    @Test
    void credentialAndPrivateKeyContentRemainsRejected() {
        String[] bodies = {
            "# Authorization: Bearer abcdef0123456789\ncheckout_success_total 1\n",
            "# -----BEGIN PRIVATE KEY-----\ncheckout_success_total 1\n",
            "checkout_success_total 1\n# client_secret=shh\n",
            "http_requests{api_key=\"abc\"} 1\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("privacy");
        }
    }

    @Test
    void harmlessMethodValuesAreAcceptedAndIgnoredAsBusinessCounters() {
        String body =
                "http_server_requests_seconds_count{method=\"findLockedByProductId\",uri=\"/x\"} 1\n"
                        + "http_server_requests_seconds_count{method=\"findByCustomerId\"} 1\n"
                        + "checkout_success_total 3\n";

        Map<String, Long> parsed = PrometheusCounterParser.parse(body);

        assertThat(parsed).containsOnlyKeys("checkout.success");
        assertThat(parsed.get("checkout.success")).isEqualTo(3L);
    }

    @Test
    void escapedAndStructuralCharactersInsideQuotedValuesAreHandled() {
        // Escaped quote, escaped backslash, comma and braces inside a quoted
        // value: the block tokenizes cleanly and the family stays ignored.
        String body =
                "http_requests{method=\"a\\\"b\\\\c,d{e}f\"} 1\ncheckout_success_total 1\n";

        assertThat(PrometheusCounterParser.parse(body)).containsOnlyKeys("checkout.success");
    }

    @Test
    void malformedLabelBlocksFailClosedAndAreNeverSilentlyIgnored() {
        String[] bodies = {
            // Unterminated quoted value.
            "http_requests{method=\"findBy} 1\n",
            // Unterminated label block (no closing brace).
            "http_requests{method=\"x\" 1\n",
            // Missing '=' between key and value.
            "http_requests{method\"x\"} 1\n",
            // Trailing comma with no following label.
            "http_requests{method=\"x\",} 1\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("Malformed label block");
        }
    }

    @Test
    void sensitiveSubstringInsideMetricNameIsNotAPrivacyRejection() {
        String body = "productid_lookup_total 3\ncheckout_success_total 1\n";

        assertThat(PrometheusCounterParser.parse(body)).containsOnlyKeys("checkout.success");
    }

    @Test
    void whitespaceBeforeBraceWithSensitiveKeysIsRejected() {
        // Space or tab between the metric name and `{` must not let a label
        // block masquerade as an ordinary scalar sample value on an ignored
        // family: the keys are screened exactly as in the immediate-brace form.
        String[] bodies = {
            "http_requests {productId=\"x\"} 1\n",
            "http_requests {customerId=\"x\"} 1\n",
            "http_requests\t{productId=\"x\"} 1\n",
            "http_requests\t{customerId=\"x\"} 1\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("privacy");
        }
    }

    @Test
    void whitespaceBeforeBraceWithHarmlessKeyIsRejectedAsMalformed() {
        // Even a benign key is malformed sample syntax after whitespace, and
        // is failed closed rather than silently ignored.
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests {method=\"findLockedByProductId\"} 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed label block");
    }

    @Test
    void missingSeparatorAfterLabelBlockIsRejected() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"}1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed label block");
    }

    @Test
    void missingSeparatorBeforeSensitiveSecondBlockIsPrivacyRejected() {
        // The missing-separator rejection must not happen before later
        // apparent blocks are screened: a sensitive key there is a privacy
        // rejection, exactly as in a well-formed sample.
        String[] bodies = {
            "http_requests{method=\"findLockedByProductId\"}1{productId=\"x\"} 2\n",
            "http_requests{method=\"findLockedByProductId\"}1{customerId=\"x\"} 2\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("privacy");
        }
    }

    @Test
    void missingSeparatorBeforeHarmlessSecondBlockIsRejectedAsMalformed() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"}1{method=\"x\"} 2\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed label block");

        // The valid form of the same sample (separator present, no second
        // block) remains accepted and ignored as a business counter.
        assertThat(
                        PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"} 1\n"
                                        + "checkout_success_total 2\n"))
                .containsOnlyKeys("checkout.success")
                .containsEntry("checkout.success", 2L);
    }

    @Test
    void missingSeparatorBeforeUnterminatedSecondBlockFailsClosed() {
        // Harmless key, unterminated block: malformed from the tokenizer.
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"}1{method=\"x\" 2\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed");

        // Sensitive key in the unterminated block: privacy rejection while
        // tokenizing, before the missing `}` is reached.
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"}1{productId=\"x\" 2\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("privacy");
    }

    @Test
    void validImmediateBraceSampleWithHarmlessMethodValueIsAcceptedAndIgnored() {
        String body =
                "http_requests{method=\"findLockedByProductId\"} 1\ncheckout_success_total 2\n";

        assertThat(PrometheusCounterParser.parse(body))
                .containsOnlyKeys("checkout.success")
                .containsEntry("checkout.success", 2L);
    }

    @Test
    void malformedMetricNameWithSensitiveKeysIsRejected() {
        // A malformed metric-name prefix must not stop the parser before the
        // label tokenizer: sensitive keys are still privacy rejections.
        String[] bodies = {
            "http_requests.foo{productId=\"x\"} 1\n",
            "http_requests.foo{customerId=\"x\"} 1\n",
            "1http_requests{productId=\"x\"} 1\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("privacy");
        }
    }

    @Test
    void malformedMetricNameWithHarmlessKeyFailsClosedAsMalformed() {
        // The label block itself tokenizes cleanly and the method value is
        // harmless, but the metric syntax is malformed: fail closed, never
        // silently ignore the sample as an ordinary non-business metric.
        String[] bodies = {
            "http_requests.foo{method=\"findLockedByProductId\"} 1\n",
            "1http_requests{method=\"findLockedByProductId\"} 1\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("Malformed metric name");
        }

        // The valid immediate-brace form of the same sample still parses.
        assertThat(
                        PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"} 1\n"
                                        + "checkout_success_total 2\n"))
                .containsOnlyKeys("checkout.success");
    }

    @Test
    void interveningTokenBeforeLabelBlockWithSensitiveKeysIsRejected() {
        // An intervening token (`foo`) between the metric name and a later
        // label block must not let the sample be ignored unscreened: the
        // remaining block is tokenized and sensitive keys still reject.
        String[] bodies = {
            "http_requests foo {productId=\"x\"} 1\n",
            "http_requests foo {customerId=\"x\"} 1\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("privacy");
        }
    }

    @Test
    void interveningTokenBeforeHarmlessLabelBlockFailsClosedAsMalformed() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests foo {method=\"findLockedByProductId\"} 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed");

        // The valid immediate-brace form of the same sample remains accepted
        // and ignored as a business counter.
        assertThat(
                        PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"} 1\n"
                                        + "checkout_success_total 2\n"))
                .containsOnlyKeys("checkout.success")
                .containsEntry("checkout.success", 2L);
    }

    @Test
    void secondLabelBlockAfterValidFirstBlockWithSensitiveKeysIsRejected() {
        // A valid first block must not shield a later apparent block: every
        // remaining block is screened, with or without a space before `{`.
        String[] bodies = {
            "http_requests{method=\"findLockedByProductId\"} foo{productId=\"x\"} 1\n",
            "http_requests{method=\"findLockedByProductId\"} foo {customerId=\"x\"} 1\n",
            "http_requests foo {method=\"findLockedByProductId\"} {productId=\"x\"} 1\n",
            "checkout_success_total foo{productId=\"x\"} 1\n",
        };
        for (String body : bodies) {
            assertThatThrownBy(() -> PrometheusCounterParser.parse(body))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("privacy");
        }
    }

    @Test
    void secondHarmlessLabelBlockAfterValidFirstBlockFailsClosedAsMalformed() {
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests{method=\"findLockedByProductId\"} foo{method=\"x\"} 1\n"
                                        + "checkout_success_total 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed");
    }

    @Test
    void interveningTokenBeforeUnterminatedLabelBlockFailsClosed() {
        // A sensitive key in the unterminated block is a privacy rejection
        // (detected while tokenizing, before the missing `}` is reached).
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse("http_requests foo {productId=\"x\" 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("privacy");
        assertThatThrownBy(
                        () -> PrometheusCounterParser.parse(
                                "http_requests foo {method=\"findLockedByProductId\" 1\n"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("Malformed");
    }

    @Test
    void allEightAllowlistedFamiliesParse() {
        String body =
                """
                checkout_success_total 1
                checkout_failure_total 2
                checkout_idempotent_replay_total 3
                checkout_idempotent_conflict_total 4
                inventory_reservation_success_total 5
                inventory_reservation_rejected_total 6
                payment_authorization_success_total 7
                payment_authorization_declined_total 8
                """;

        assertThat(PrometheusCounterParser.parse(body)).hasSize(8);
    }

    /** Builds an exposition of exactly {@code size} characters ending in a comment. */
    private static String expositionOfSize(int size) {
        StringBuilder body = new StringBuilder("checkout_success_total 1\n# ");
        while (body.length() < size) {
            body.append('x');
        }
        return body.toString();
    }

    /** Builds an exposition carrying exactly {@code sampleCount} sample lines. */
    private static String expositionWithSamples(int sampleCount) {
        StringBuilder body = new StringBuilder("checkout_success_total 1\n");
        for (int i = 1; i < sampleCount; i++) {
            body.append("http_requests 1\n");
        }
        body.setLength(body.length() - 1);
        return body.toString();
    }
}
