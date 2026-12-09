import { HttpErrorResponse } from '@angular/common/http';
import { AiErrorDetail, AiFailureResponse, AiServiceError } from '../models/ai-error';

const PROVIDER_LABELS: Record<string, string> = { 'github-copilot': 'GitHub Copilot', gemini: 'Gemini' };

export function providerLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider;
}

/** Messages that depend on what the user was doing. */
export interface AiErrorCopy {
  /** Shown for 400, e.g. "Check the certification name and provider, then try again." */
  badRequest: string;
  /** Shown for 401. */
  unauthorized?: string;
}

/** Turns an HTTP error from an AI endpoint into an AiServiceError with user-friendly text. */
export function toAiServiceError(err: HttpErrorResponse, copy: AiErrorCopy): AiServiceError {
  if (err.status === 0) {
    return new AiServiceError('network', "Couldn't reach the server. Check your connection and that the server is running, then try again.");
  }
  if (err.status === 400) return new AiServiceError('request', copy.badRequest);
  if (err.status === 401) {
    return new AiServiceError('auth', copy.unauthorized ?? 'Your session has ended. Sign in again and retry.');
  }
  if (err.status === 502 && isFailureResponse(err.error)) {
    const body = err.error;
    const details: AiErrorDetail[] = body.failures.map((f) => ({
      provider: providerLabel(f.provider),
      category: f.category,
      message: f.message,
    }));
    return new AiServiceError(body.category, body.message, details);
  }
  if (err.status === 502) {
    return new AiServiceError('api', "The AI services couldn't complete the request. Try again shortly.");
  }
  return new AiServiceError('server', 'The server ran into a problem. Try again shortly.');
}

function isFailureResponse(body: unknown): body is AiFailureResponse {
  if (typeof body !== 'object' || body === null) return false;
  const b = body as Partial<AiFailureResponse>;
  return (
    (b.category === 'api' || b.category === 'result' || b.category === 'mixed') &&
    typeof b.message === 'string' &&
    Array.isArray(b.failures)
  );
}
