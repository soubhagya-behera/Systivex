package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/** Local evidence-grounded analysis is not enabled in this environment (503). */
public final class CandidateAnalysisDisabledException extends CandidateAnalysisException {

    public CandidateAnalysisDisabledException() {
        super(HttpStatus.SERVICE_UNAVAILABLE,
                "Local evidence-grounded analysis is disabled in this environment");
    }
}
