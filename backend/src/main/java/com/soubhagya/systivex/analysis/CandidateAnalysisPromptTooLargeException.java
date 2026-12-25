package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/** The assembled packet exceeds the fixed local-analysis prompt budget (422). */
public final class CandidateAnalysisPromptTooLargeException extends CandidateAnalysisException {

    public CandidateAnalysisPromptTooLargeException() {
        super(HttpStatus.UNPROCESSABLE_ENTITY,
                "Assembled evidence packet exceeds the local analysis prompt budget");
    }
}
