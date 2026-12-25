package com.soubhagya.systivex.twin.api;

import com.soubhagya.systivex.observation.OwnershipConflictException;
import com.soubhagya.systivex.observation.SyncForbiddenException;
import com.soubhagya.systivex.telemetry.ObservationForbiddenException;
import com.soubhagya.systivex.twin.service.EntityNotFoundException;
import com.soubhagya.systivex.analysis.CandidateAnalysisException;
import com.soubhagya.systivex.http.PayloadTooLargeException;
import com.soubhagya.systivex.intelligence.ProposalConflictException;
import com.soubhagya.systivex.intelligence.ProposalExpiredException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** Maps the failures this phase can actually produce to stable HTTP statuses. */
@RestControllerAdvice
public class RestExceptionHandler {

    @ExceptionHandler(EntityNotFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public ErrorResponse handleNotFound(EntityNotFoundException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.NOT_FOUND.value(),
                HttpStatus.NOT_FOUND.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleValidation(
            MethodArgumentNotValidException ex, HttpServletRequest request) {
        Map<String, String> fieldErrors = new HashMap<>();
        for (FieldError error : ex.getBindingResult().getFieldErrors()) {
            fieldErrors.put(error.getField(), error.getDefaultMessage());
        }
        return ErrorResponse.of(
                HttpStatus.BAD_REQUEST.value(),
                HttpStatus.BAD_REQUEST.getReasonPhrase(),
                "Request validation failed",
                request.getRequestURI(),
                fieldErrors);
    }

    /**
     * D54 candidate-analysis failures carry constant statuses and constant
     * safe messages by construction (no provider URL, model name, digest,
     * prompt, or parser body can be present), so the message is safe to map
     * verbatim into the standard {@code ErrorResponse} contract.
     */
    @ExceptionHandler(CandidateAnalysisException.class)
    public ErrorResponse handleCandidateAnalysis(
            CandidateAnalysisException ex, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        response.setStatus(ex.httpStatus().value());
        return ErrorResponse.of(
                ex.httpStatus().value(),
                ex.httpStatus().getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(PayloadTooLargeException.class)
    public ErrorResponse handlePayloadTooLarge(
            PayloadTooLargeException ex, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        response.setStatus(HttpStatus.PAYLOAD_TOO_LARGE.value());
        return payloadTooLarge(request);
    }

    /**
     * D53: Jackson parsing of a chunked/unknown-length body surfaces the
     * streaming cap as a {@link PayloadTooLargeException} wrapped inside
     * {@link HttpMessageNotReadableException}. Unwrap the cause chain and
     * answer the same fixed safe 413 as the filter fast path; all other
     * not-readable failures keep the existing 400 behavior and message.
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ErrorResponse handleNotReadable(
            HttpMessageNotReadableException ex, HttpServletRequest request,
            HttpServletResponse response) throws IOException {
        if (hasPayloadTooLargeCause(ex)) {
            response.setStatus(HttpStatus.PAYLOAD_TOO_LARGE.value());
            return payloadTooLarge(request);
        }
        response.setStatus(HttpStatus.BAD_REQUEST.value());
        return ErrorResponse.of(
                HttpStatus.BAD_REQUEST.value(),
                HttpStatus.BAD_REQUEST.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    static boolean hasPayloadTooLargeCause(Throwable ex) {
        Throwable cause = ex;
        while (cause != null) {
            if (cause instanceof PayloadTooLargeException) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }

    private static ErrorResponse payloadTooLarge(HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.PAYLOAD_TOO_LARGE.value(),
                HttpStatus.PAYLOAD_TOO_LARGE.getReasonPhrase(),
                "Request body exceeds the maximum allowed size",
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler({MethodArgumentTypeMismatchException.class, IllegalArgumentException.class})
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleBadRequest(Exception ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.BAD_REQUEST.value(),
                HttpStatus.BAD_REQUEST.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(ProposalConflictException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleProposalConflict(
            ProposalConflictException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.CONFLICT.value(),
                HttpStatus.CONFLICT.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(ProposalExpiredException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleProposalExpired(
            ProposalExpiredException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.CONFLICT.value(),
                HttpStatus.CONFLICT.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(ConcurrencyFailureException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleConcurrencyFailure(
            ConcurrencyFailureException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.CONFLICT.value(),
                HttpStatus.CONFLICT.getReasonPhrase(),
                "Request conflicts with a concurrent modification; refetch and retry",
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleConflict(DataIntegrityViolationException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.CONFLICT.value(),
                HttpStatus.CONFLICT.getReasonPhrase(),
                "Request conflicts with existing data",
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(OwnershipConflictException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleOwnershipConflict(
            OwnershipConflictException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.CONFLICT.value(),
                HttpStatus.CONFLICT.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(SyncForbiddenException.class)
    @ResponseStatus(HttpStatus.FORBIDDEN)
    public ErrorResponse handleSyncForbidden(
            SyncForbiddenException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.FORBIDDEN.value(),
                HttpStatus.FORBIDDEN.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }

    @ExceptionHandler(ObservationForbiddenException.class)
    @ResponseStatus(HttpStatus.FORBIDDEN)
    public ErrorResponse handleObservationForbidden(
            ObservationForbiddenException ex, HttpServletRequest request) {
        return ErrorResponse.of(
                HttpStatus.FORBIDDEN.value(),
                HttpStatus.FORBIDDEN.getReasonPhrase(),
                ex.getMessage(),
                request.getRequestURI(),
                null);
    }
}
