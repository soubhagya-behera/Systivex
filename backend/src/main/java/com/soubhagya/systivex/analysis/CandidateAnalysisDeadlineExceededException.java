package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/** The end-to-end analysis time budget expired (504). */
public final class CandidateAnalysisDeadlineExceededException extends CandidateAnalysisException {

    public CandidateAnalysisDeadlineExceededException() {
        super(HttpStatus.GATEWAY_TIMEOUT, "Local analysis exceeded the time budget");
    }
}
