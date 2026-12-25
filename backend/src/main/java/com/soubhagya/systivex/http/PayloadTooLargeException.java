package com.soubhagya.systivex.http;

import java.io.IOException;

/**
 * Raised the instant a streamed request body exceeds the configured cap
 * (D53). Extends {@link IOException} so it can be thrown from
 * {@code ServletInputStream.read} methods; Jackson therefore wraps it in
 * {@code HttpMessageNotReadableException}, which {@code RestExceptionHandler}
 * unwraps back to a safe 413 (see also the filter-level catch).
 */
public class PayloadTooLargeException extends IOException {

    private static final long serialVersionUID = 1L;

    public PayloadTooLargeException() {
        super("Request body exceeds the maximum allowed size");
    }
}
