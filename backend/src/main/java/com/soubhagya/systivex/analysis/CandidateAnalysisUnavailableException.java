package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/** The local provider is unreachable or failed installed-model verification (503). */
public final class CandidateAnalysisUnavailableException extends CandidateAnalysisException {

    public CandidateAnalysisUnavailableException() {
        super(HttpStatus.SERVICE_UNAVAILABLE, "Local analysis provider is unavailable");
    }
}
