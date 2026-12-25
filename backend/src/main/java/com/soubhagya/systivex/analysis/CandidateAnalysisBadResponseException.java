package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/** The local provider returned an oversized, malformed, or blank response (502). */
public final class CandidateAnalysisBadResponseException extends CandidateAnalysisException {

    public CandidateAnalysisBadResponseException() {
        super(HttpStatus.BAD_GATEWAY,
                "Local analysis returned an invalid or oversized response");
    }
}
