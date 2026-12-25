package com.soubhagya.systivex.http;

import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.function.Supplier;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * D53 streaming-safe request body-size cap for {@code /api/**} only.
 *
 * <p>Fast path: a declared {@code Content-Length} over the cap is rejected
 * with 413 before the body is read. Streaming path: the request is wrapped so
 * every byte read through {@code getInputStream()}/{@code getReader()} is
 * counted; the instant the count exceeds the cap a
 * {@link PayloadTooLargeException} is thrown, so chunked/unknown-length
 * bodies cannot bypass the cap. The exception is caught here (filter-level,
 * e.g. slice tests or unwound errors) and, when Jackson wraps it during MVC
 * parsing, unwrapped by {@code RestExceptionHandler} — both produce the same
 * fixed safe 413 {@code ErrorResponse} JSON.
 *
 * <p>Metric exactly-once: {@code systivex.http.payload_too_large} is
 * incremented at the single throw site inside the counting stream (guarded
 * per-request), not in the filter catch and not in
 * {@code RestExceptionHandler}. The declared-length fast path increments
 * once in {@code reject}. So whether the filter or the MVC advice answers,
 * the counter moves exactly once per rejected request.
 */
public class RequestBodySizeLimitFilter extends OncePerRequestFilter {

    private final long maxRequestBodyBytes;
    private final Supplier<MeterRegistry> meterRegistrySupplier;

    public RequestBodySizeLimitFilter(
            SystivexHttpProperties properties, ObjectProvider<MeterRegistry> meterRegistry) {
        this(properties == null ? 262144L : properties.getMaxRequestBodyBytes(),
                meterRegistry == null ? null : meterRegistry::getIfAvailable);
    }

    public RequestBodySizeLimitFilter(long maxRequestBodyBytes, MeterRegistry meterRegistry) {
        this(maxRequestBodyBytes, () -> meterRegistry);
    }

    private RequestBodySizeLimitFilter(long maxRequestBodyBytes,
                                       Supplier<MeterRegistry> meterRegistrySupplier) {
        this.maxRequestBodyBytes = maxRequestBodyBytes;
        this.meterRegistrySupplier = meterRegistrySupplier == null ? () -> null : meterRegistrySupplier;
    }

    public long getMaxRequestBodyBytes() {
        return maxRequestBodyBytes;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !HttpErrorResponses.isApiPath(request);
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {
        long declared = request.getContentLengthLong();
        if (declared > maxRequestBodyBytes) {
            reject(request, response, true);
            return;
        }
        CountingRequest counting = new CountingRequest(request, maxRequestBodyBytes, this::incrementCounter);
        try {
            filterChain.doFilter(counting, response);
        } catch (PayloadTooLargeException ex) {
            // Stream path already counted at the throw site; only count here
            // if the exception somehow bypassed the counting stream.
            reject(request, response, !counting.hasCountedExceed());
        }
    }

    private void reject(HttpServletRequest request, HttpServletResponse response, boolean countMetric)
            throws IOException {
        if (countMetric) {
            incrementCounter();
        }
        if (!response.isCommitted()) {
            HttpErrorResponses.writePayloadTooLarge(request, response);
        }
    }

    private void incrementCounter() {
        MeterRegistry registry = meterRegistrySupplier.get();
        if (registry != null) {
            registry.counter("systivex.http.payload_too_large").increment();
        }
    }

    /** Counts every byte read; throws once the cap is exceeded. */
    static final class CountingRequest extends HttpServletRequestWrapper {

        private final long maxBytes;
        private final Runnable onExceeded;
        private CountingServletInputStream stream;
        private BufferedReader reader;

        CountingRequest(HttpServletRequest request, long maxBytes) {
            this(request, maxBytes, () -> { });
        }

        CountingRequest(HttpServletRequest request, long maxBytes, Runnable onExceeded) {
            super(request);
            this.maxBytes = maxBytes;
            this.onExceeded = onExceeded == null ? () -> { } : onExceeded;
        }

        boolean hasCountedExceed() {
            return stream != null && stream.exceedCounted;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (reader != null) {
                throw new IllegalStateException("getReader() has already been called");
            }
            if (stream == null) {
                stream = new CountingServletInputStream(super.getInputStream(), maxBytes, onExceeded);
            }
            return stream;
        }

        @Override
        public BufferedReader getReader() throws IOException {
            if (stream != null) {
                throw new IllegalStateException("getInputStream() has already been called");
            }
            if (reader == null) {
                Charset charset = charset();
                reader = new BufferedReader(new InputStreamReader(getInputStreamUnchecked(), charset));
            }
            return reader;
        }

        private ServletInputStream getInputStreamUnchecked() throws IOException {
            // Bypass the getReader-started guard above by building the stream directly.
            // getReader() therefore reads through the same byte-counting stream.
            if (stream == null) {
                stream = new CountingServletInputStream(super.getInputStream(), maxBytes, onExceeded);
            }
            return stream;
        }

        private Charset charset() {
            String encoding = getCharacterEncoding();
            if (encoding == null || encoding.isBlank()) {
                return StandardCharsets.UTF_8;
            }
            try {
                return Charset.forName(encoding);
            } catch (IllegalArgumentException e) {
                return StandardCharsets.UTF_8;
            }
        }
    }

    static final class CountingServletInputStream extends ServletInputStream {

        private final ServletInputStream delegate;
        private final long maxBytes;
        private final Runnable onExceeded;
        private long count;
        private boolean exceedCounted;

        CountingServletInputStream(ServletInputStream delegate, long maxBytes) {
            this(delegate, maxBytes, () -> { });
        }

        CountingServletInputStream(ServletInputStream delegate, long maxBytes, Runnable onExceeded) {
            this.delegate = delegate;
            this.maxBytes = maxBytes;
            this.onExceeded = onExceeded == null ? () -> { } : onExceeded;
        }

        @Override
        public int read() throws IOException {
            int b = delegate.read();
            if (b != -1) {
                countByte(1);
            }
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int n = delegate.read(b, off, len);
            if (n > 0) {
                countByte(n);
            }
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            // Skipped bytes are still consumed body bytes; count conservatively.
            long skipped = delegate.skip(n);
            if (skipped > 0) {
                countByte(skipped);
            }
            return skipped;
        }

        @Override
        public int available() throws IOException {
            return delegate.available();
        }

        @Override
        public void close() throws IOException {
            delegate.close();
        }

        @Override
        public synchronized void mark(int readlimit) {
            delegate.mark(readlimit);
        }

        @Override
        public synchronized void reset() throws IOException {
            // Reset would let a caller re-read bytes uncounted by a fresh pass;
            // the count intentionally is not rolled back (fail-closed).
            delegate.reset();
        }

        @Override
        public boolean markSupported() {
            return delegate.markSupported();
        }

        @Override
        public boolean isFinished() {
            return false;
        }

        @Override
        public boolean isReady() {
            return true;
        }

        @Override
        public void setReadListener(ReadListener readListener) {
            // Async reads are not used by this API; delegate when supported by the
            // underlying stream is unsafe with counting, so this is a no-op and
            // isFinished/isReady report a synchronous, always-ready stream.
        }

        private void countByte(long n) throws IOException {
            count += n;
            if (count > maxBytes) {
                if (!exceedCounted) {
                    exceedCounted = true;
                    onExceeded.run();
                }
                throw new PayloadTooLargeException();
            }
        }
    }
}
