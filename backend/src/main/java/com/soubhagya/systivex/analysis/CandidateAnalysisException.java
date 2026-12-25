package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/**
 * Base for the fixed, safe candidate-analysis failures (D54). Every subclass
 * carries a constant HTTP status and a constant message constructed by the
 * subclass itself — no constructor accepts provider text, URLs, model names,
 * digests, prompts, or parser bodies, so nothing sensitive can leak through
 * {@link com.soubhagya.systivex.twin.api.RestExceptionHandler}.
 */
public abstract class CandidateAnalysisException extends RuntimeException {

    private final HttpStatus httpStatus;

    protected CandidateAnalysisException(HttpStatus httpStatus, String fixedMessage) {
        super(fixedMessage);
        this.httpStatus = httpStatus;
    }

    public HttpStatus httpStatus() {
        return httpStatus;
    }
}
