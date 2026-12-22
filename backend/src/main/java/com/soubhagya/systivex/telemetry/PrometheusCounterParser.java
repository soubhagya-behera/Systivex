package com.soubhagya.systivex.telemetry;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Phase 6 deterministic parser for Prometheus text exposition.
 *
 * <p>Pure, bounded, independently unit-testable: no I/O, no Spring, no
 * state. Returns logical counter names to non-negative integral values.
 *
 * <p>Fail-closed rules (any violation throws {@link IllegalArgumentException}
 * and the whole observation run aborts with no writes):
 *
 * <ul>
 *   <li>payload over {@code MAX_CHARS} or {@code MAX_LINES} is rejected
 *       (bounded cardinality / bounded work);
 *   <li>raw payload matching the privacy deny-list (credentials, tokens,
 *       {@code CUST-}/{@code SKU-} identifier values) is rejected — defense in
 *       depth on top of allowlist-only extraction (raw text is never stored).
 *       Per D50, actual {@code customerId}/{@code productId} <em>label keys</em>
 *       are also rejected (normalized, case-insensitive), while those substrings
 *       inside label values, metric names, or method names are not privacy
 *       violations; malformed or unterminated label blocks fail closed;
 *   <li>an allowlisted family carrying labels ({@code {...}}) is rejected
 *       (the instrumented counters are tag-free; labels would be unbounded
 *       cardinality and a leak vector);
 *   <li>a non-allowlisted family containing a business keyword is rejected
 *       as an unsupported metric family (must be reviewed before ingestion);
 *   <li>non-integral, negative, NaN/infinite, or conflicting duplicate
 *       values are rejected (business counters are non-negative integers).
 * </ul>
 *
 * <p>All other families (http_, jvm_, process_, system_, tomcat_,
 * hikaricp_, …) and comment lines ({@code # HELP} / {@code # TYPE}) are
 * ignored. Absent families are reported as absent by the caller — never
 * inferred as zero.
 */
public final class PrometheusCounterParser {

    static final int MAX_CHARS = 262144;
    static final int MAX_LINES = 10000;

    // Raw-body credential/identifier-value deny (D50 §D): bare customerId/
    // productId substrings are deliberately absent — those are screened
    // precisely, by normalized label key, in tokenizeLabelBlock. Substrings
    // inside harmless label values such as method="findLockedByProductId"
    // must not abort the run.
    private static final Pattern PRIVACY_DENY =
            Pattern.compile(
                    "password|passwd|secret|bearer|api[_-]?key|access[_-]?token|-----BEGIN"
                            + "|CUST-|SKU-",
                    Pattern.CASE_INSENSITIVE);

    /** Remainder of a sample line after name/label block: value plus optional timestamp. */
    private static final Pattern SAMPLE_VALUE =
            Pattern.compile("^(\\S+)(\\s+\\d+)?$");

    private PrometheusCounterParser() {}

    /**
     * Parses exposition text into logical counter values.
     *
     * @throws IllegalArgumentException on any fail-closed rule above
     */
    public static Map<String, Long> parse(String body) {
        if (body == null || body.isBlank()) {
            throw new IllegalArgumentException("Prometheus exposition is empty");
        }
        if (body.length() > MAX_CHARS) {
            throw new IllegalArgumentException(
                    "Prometheus exposition exceeds " + MAX_CHARS + " characters");
        }
        if (PRIVACY_DENY.matcher(body).find()) {
            throw new IllegalArgumentException(
                    "Prometheus exposition contains privacy-sensitive content; rejecting run");
        }
        Map<String, Long> counters = new LinkedHashMap<>();
        int lines = 0;
        for (String raw : body.split("\n")) {
            String line = raw.trim();
            if (line.isEmpty() || line.startsWith("#")) {
                continue;
            }
            lines++;
            if (lines > MAX_LINES) {
                throw new IllegalArgumentException(
                        "Prometheus exposition exceeds " + MAX_LINES + " samples");
            }
            int nameEnd = metricNameEnd(line);
            if (nameEnd < 0) {
                // The line does not begin with a valid metric name. If it still
                // carries an apparent label block, that block is tokenized under
                // the same rules (sensitive keys / malformed syntax throw there)
                // and the sample is then rejected as malformed — a malformed
                // metric-name prefix must not let label keys bypass screening.
                int brace = line.indexOf('{');
                if (brace >= 0) {
                    screenRemainingLabelBlocks(line, brace);
                    throw malformedMetricSample(line, brace);
                }
                // Otherwise a non-sample line (exemplar, unknown extension):
                // ignored, as only allowlisted counter samples become facts.
                continue;
            }
            String name = line.substring(0, nameEnd);
            int cursor = nameEnd;
            boolean labelled = false;
            if (cursor < line.length() && line.charAt(cursor) == '{') {
                // A sample carrying a label block must tokenize completely or
                // fail closed (D50 §D) — never silently ignored, whatever the
                // family. Tokenization also rejects sensitive label keys.
                cursor = tokenizeLabelBlock(line, cursor);
                labelled = true;
                // The closing brace must be followed by a whitespace separator
                // before the sample value (or end of line, rejected below as a
                // missing value): `name{labels}1` is malformed, not a sample.
                // Before rejecting, screen every remaining apparent label
                // block after the first block (e.g. `name{...}1{productId="x"}`):
                // sensitive keys throw the privacy rejection and malformed or
                // unterminated blocks fail closed from the tokenizer; a
                // well-formed harmless later block still reaches the
                // malformed-label-block rejection below.
                if (cursor < line.length() && !Character.isWhitespace(line.charAt(cursor))) {
                    screenRemainingLabelBlocks(line, cursor);
                    throw malformedLabelBlock(line);
                }
            } else if (cursor < line.length() && !Character.isWhitespace(line.charAt(cursor))) {
                // The name prefix is malformed: metricNameEnd stopped at a
                // character that is neither `{` nor a separator (e.g. `.` in
                // `http_requests.foo{...}`). If this line carries an apparent
                // label block, tokenize it under the same rules (sensitive
                // keys / malformed syntax throw there) and then reject the
                // sample as malformed — never silently ignore it as an
                // ordinary non-business metric with a scalar-looking value.
                int brace = line.indexOf('{', cursor);
                if (brace >= 0) {
                    screenRemainingLabelBlocks(line, brace);
                    throw malformedMetricSample(line, brace);
                }
            } else {
                // Whitespace between the metric name and `{` does not turn a
                // label block into an ordinary scalar value (which would let
                // sensitive keys bypass screening on ignored families): the
                // block is tokenized under the same rules — sensitive keys and
                // malformed syntax throw from the tokenizer — and a well-formed
                // but misplaced block is then rejected as malformed.
                int afterWhitespace = skipWhitespace(line, cursor);
                if (afterWhitespace > cursor
                        && afterWhitespace < line.length()
                        && line.charAt(afterWhitespace) == '{') {
                    int blockEnd = tokenizeLabelBlock(line, afterWhitespace);
                    screenRemainingLabelBlocks(line, blockEnd);
                    throw malformedLabelBlock(line);
                }
            }
            Matcher value = SAMPLE_VALUE.matcher(line.substring(cursor).trim());
            if (!value.matches()) {
                // Malformed sample about to be ignored (or rejected below):
                // every remaining apparent label block anywhere later in the
                // line (e.g. an intervening token before `{...}`, or a second
                // block after a well-formed first one) must still be screened
                // fail-closed — sensitive keys and malformed/unterminated
                // blocks throw from the tokenizer, a well-formed misplaced
                // block throws as a malformed sample.
                rejectUnscreenedLabelBlock(line, cursor);
                if (labelled) {
                    throw new IllegalArgumentException(
                            "Malformed label block or sample value for metric: " + name);
                }
                continue;
            }
            // Even a scalar-looking remainder can carry an unscreened apparent
            // label block (e.g. inside the value token `foo{...}`, or a second
            // block after a valid first block on an ignored family): screen
            // everything from `cursor` before this sample is ignored, treated
            // as a business family, or accepted as an allowlisted counter.
            // A properly placed block consumed above starts before `cursor`,
            // so valid ordinary/labelled samples are unaffected.
            rejectUnscreenedLabelBlock(line, cursor);
            String logical = AllowedCounters.PROMETHEUS_TO_LOGICAL.get(name);
            if (logical == null) {
                if (isBusinessFlavoured(name)) {
                    throw new IllegalArgumentException(
                            "Unsupported metric family: " + name);
                }
                continue;
            }
            if (labelled) {
                throw new IllegalArgumentException(
                        "Unexpected labels on allowlisted counter: " + name);
            }
            long counterValue = parseCounterValue(name, value.group(1));
            Long previous = counters.get(logical);
            if (previous != null && previous != counterValue) {
                throw new IllegalArgumentException(
                        "Conflicting duplicate samples for counter: " + name);
            }
            counters.put(logical, counterValue);
        }
        return Map.copyOf(counters);
    }

    /**
     * End index (exclusive) of the metric name at the start of {@code line},
     * or -1 when the line does not begin with a metric name.
     */
    private static int metricNameEnd(String line) {
        if (line.isEmpty()) {
            return -1;
        }
        char first = line.charAt(0);
        if (!isMetricNameStart(first)) {
            return -1;
        }
        int i = 1;
        while (i < line.length() && isMetricNamePart(line.charAt(i))) {
            i++;
        }
        return i;
    }

    private static boolean isMetricNameStart(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_' || c == ':';
    }

    private static boolean isMetricNamePart(char c) {
        return isMetricNameStart(c) || (c >= '0' && c <= '9');
    }

    /**
     * Tokenizes the label block starting at {@code openBrace} (which must point
     * at {@code '{'}) and returns the index just past the closing {@code '}'}.
     *
     * <p>Bounded single pass over the already length-bounded line. Quoted label
     * values may contain escaped quotes/backslashes (a backslash consumes the
     * following character verbatim) and commas or braces. Only label <em>keys</em>
     * are compared, after normalization (lower-cased, {@code _}/{@code -} removed),
     * against {@code customerid}/{@code productid}; values are never inspected for
     * those substrings, so harmless instrumentation values such as
     * {@code method="findLockedByProductId"} pass. Any malformed structure —
     * including an unterminated quote or block — throws, failing the whole run
     * closed; label keys and values are never retained.
     */
    private static int tokenizeLabelBlock(String line, int openBrace) {
        int i = openBrace + 1;
        i = skipWhitespace(line, i);
        if (i < line.length() && line.charAt(i) == '}') {
            return i + 1;
        }
        while (true) {
            i = skipWhitespace(line, i);
            int keyStart = i;
            while (i < line.length() && isLabelKeyChar(line.charAt(i))) {
                i++;
            }
            if (i == keyStart) {
                throw malformedLabelBlock(line);
            }
            if (isSensitiveLabelKey(line.substring(keyStart, i))) {
                throw new IllegalArgumentException(
                        "Prometheus exposition contains privacy-sensitive content; rejecting run");
            }
            i = skipWhitespace(line, i);
            if (i >= line.length() || line.charAt(i) != '=') {
                throw malformedLabelBlock(line);
            }
            i = skipWhitespace(line, i + 1);
            if (i >= line.length() || line.charAt(i) != '"') {
                throw malformedLabelBlock(line);
            }
            i++;
            boolean closed = false;
            while (i < line.length()) {
                char c = line.charAt(i);
                if (c == '\\') {
                    if (i + 1 >= line.length()) {
                        throw malformedLabelBlock(line);
                    }
                    i += 2;
                } else if (c == '"') {
                    i++;
                    closed = true;
                    break;
                } else {
                    i++;
                }
            }
            if (!closed) {
                throw malformedLabelBlock(line);
            }
            i = skipWhitespace(line, i);
            if (i >= line.length()) {
                throw malformedLabelBlock(line);
            }
            char next = line.charAt(i);
            if (next == ',') {
                i++;
            } else if (next == '}') {
                return i + 1;
            } else {
                throw malformedLabelBlock(line);
            }
        }
    }

    /**
     * Rejection for a sample whose label block tokenized cleanly but whose
     * metric-name prefix is malformed (invalid start character, or a name
     * continuing with a character such as {@code '.'} before the block).
     */
    private static IllegalArgumentException malformedMetricSample(String line, int brace) {
        String prefix = line.substring(0, brace).trim();
        return new IllegalArgumentException(
                "Malformed metric name or sample syntax for metric: " + prefix);
    }

    /**
     * Screens any remaining apparent label block at or after {@code from} on a
     * malformed sample line that is about to be ignored: the block is tokenized
     * under the same bounded rules (sensitive keys and malformed syntax throw
     * there), and a well-formed but misplaced block is rejected as a malformed
     * sample. Lines with no remaining {@code '{'} return normally. This is the
     * catch-all behind the specific malformed-prefix paths above, so no
     * formatting variant can leave a label block unscreened on an ignored line.
     */
    private static void rejectUnscreenedLabelBlock(String line, int from) {
        int brace = line.indexOf('{', from);
        if (brace >= 0 && screenRemainingLabelBlocks(line, from)) {
            throw malformedMetricSample(line, brace);
        }
    }

    /**
     * Tokenizes every remaining apparent label block at or after {@code from}
     * (not just the first, so a sensitive key in a later block cannot hide
     * behind an earlier harmless one) and returns whether any block was found.
     * Each block is tokenized under the bounded rules in
     * {@link #tokenizeLabelBlock}: sensitive keys throw the privacy rejection
     * and malformed/unterminated blocks throw the malformed-block rejection.
     * Quoted braces/commas inside a tokenized block are consumed by the
     * tokenizer, so the scan resumes strictly after each block's closing brace.
     */
    private static boolean screenRemainingLabelBlocks(String line, int from) {
        boolean found = false;
        int searchFrom = from;
        int brace;
        while ((brace = line.indexOf('{', searchFrom)) >= 0) {
            searchFrom = tokenizeLabelBlock(line, brace);
            found = true;
        }
        return found;
    }

    private static IllegalArgumentException malformedLabelBlock(String line) {
        int brace = line.indexOf('{');
        String metric = brace > 0 ? line.substring(0, brace) : line;
        return new IllegalArgumentException("Malformed label block for metric: " + metric);
    }

    private static boolean isLabelKeyChar(char c) {
        return (c >= 'a' && c <= 'z')
                || (c >= 'A' && c <= 'Z')
                || (c >= '0' && c <= '9')
                || c == '_'
                || c == '-';
    }

    private static boolean isSensitiveLabelKey(String key) {
        String normalized = key.toLowerCase(Locale.ROOT).replace("_", "").replace("-", "");
        return normalized.equals("customerid") || normalized.equals("productid");
    }

    private static int skipWhitespace(String line, int i) {
        while (i < line.length() && Character.isWhitespace(line.charAt(i))) {
            i++;
        }
        return i;
    }

    private static boolean isBusinessFlavoured(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        for (String keyword : AllowedCounters.BUSINESS_KEYWORDS) {
            if (lower.contains(keyword)) {
                return true;
            }
        }
        return false;
    }

    private static long parseCounterValue(String name, String raw) {
        final double value;
        try {
            value = Double.parseDouble(raw);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException(
                    "Malformed counter value for " + name + ": " + raw);
        }
        if (Double.isNaN(value) || Double.isInfinite(value) || value < 0) {
            throw new IllegalArgumentException(
                    "Invalid counter value for " + name + ": " + raw);
        }
        if (value != Math.floor(value) || value > 9_000_000_000_000_000L) {
            throw new IllegalArgumentException(
                    "Non-integral counter value for " + name + ": " + raw);
        }
        return (long) value;
    }
}
