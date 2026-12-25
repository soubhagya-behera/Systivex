package com.soubhagya.systivex.analysis;

import org.springframework.http.HttpStatus;

/** The server-assembled packet could not be prepared for local analysis (422). */
public final class CandidateAnalysisInvalidPacketException extends CandidateAnalysisException {

    public CandidateAnalysisInvalidPacketException() {
        super(HttpStatus.UNPROCESSABLE_ENTITY,
                "Assembled evidence packet could not be prepared for local analysis");
    }
}
