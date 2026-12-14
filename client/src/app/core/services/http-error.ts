import { HttpErrorResponse } from '@angular/common/http';

/** Thrown by the catalog and tracker APIs. `status` is 0 when the server couldn't be reached. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Turns an HTTP error into an `ApiError` with the server's client-safe message. */
export function toApiError(error: HttpErrorResponse, service = 'certification service'): ApiError {
  if (error.status === 0) return new ApiError(`Could not reach the ${service}. Is the server running?`, 0);
  return new ApiError(error.error?.error ?? `Unexpected error (${error.status}).`, error.status);
}
