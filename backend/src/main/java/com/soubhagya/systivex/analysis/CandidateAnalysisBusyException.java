package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/** The single-flight local provider is busy with another inference (429). */
public final class CandidateAnalysisBusyException extends CandidateAnalysisException {

    public CandidateAnalysisBusyException() {
        super(HttpStatus.TOO_MANY_REQUESTS, "Local analysis provider is busy; retry later");
    }
}
