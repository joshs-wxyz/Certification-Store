import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';
import {
  CertificationValidationRequest,
  CertificationValidationResponse,
} from '../models/certification-validation';
import { toAiServiceError } from './ai-error';

/**
 * Validity check endpoint: the configured provider order (Copilot SDK first, Gemini as fallback).
 * (`/api/certifications/validate/gemini` puts Gemini, with Google Search, first instead.)
 */
export const VALIDATE_URL = '/api/certifications/validate';

/** Asks the BFF whether a certification is real. The AI calls happen server-side only. */
@Injectable({ providedIn: 'root' })
export class CertificationValidationApi {
  private readonly http = inject(HttpClient);

  /** Errors are emitted as AiServiceError. */
  validate(request: CertificationValidationRequest): Observable<CertificationValidationResponse> {
    const body = { title: request.title.trim(), vendor: request.vendor.trim() };
    return this.http.post<CertificationValidationResponse>(VALIDATE_URL, body).pipe(
      catchError((err: HttpErrorResponse) =>
        throwError(() =>
          toAiServiceError(err, {
            badRequest: 'Check the certification name and provider, then try again.',
            unauthorized: 'Your session has ended. Sign in again to check certifications.',
          }),
        ),
      ),
    );
  }
}
