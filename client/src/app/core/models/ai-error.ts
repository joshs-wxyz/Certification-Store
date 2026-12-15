// Mirrors the 502 body built by AllProvidersFailedError in server/src/study-plan.service.ts
// and the categories in server/src/ai-errors.ts. Keep in sync (same commit).

/** Where one provider failed: the AI service itself (`api`) or the answer it gave (`result`). */
export type AiFailureCategory = 'api' | 'result';

export interface AiProviderFailure {
  provider: string;
  category: AiFailureCategory;
  /** Technical reason, for developers. */
  reason: string;
  /** Plain-language explanation, for users. */
  message: string;
}

/** Body of a 502 response when every provider failed. */
export interface AiFailureResponse {
  error: string;
  category: AiFailureCategory | 'mixed';
  message: string;
  failures: AiProviderFailure[];
}

/**
 * Every way an AI request can fail, as shown to the user:
 * `api`/`result`/`mixed` come from the providers; the rest happen before the AI is reached.
 */
export type AiErrorKind = AiFailureCategory | 'mixed' | 'network' | 'request' | 'auth' | 'server';

export interface AiErrorDetail {
  provider: string;
  category: AiFailureCategory;
  message: string;
}

const TITLES: Record<AiErrorKind, string> = {
  api: 'AI service problem',
  result: 'AI answer problem',
  mixed: 'AI service and answer problems',
  network: 'Connection problem',
  request: 'Request problem',
  auth: 'Signed out',
  server: 'Server problem',
};

/** A failed AI request, with a category the UI can show and one detail line per provider. */
export class AiServiceError extends Error {
  override readonly name = 'AiServiceError';

  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly details: readonly AiErrorDetail[] = [],
  ) {
    super(message);
  }

  get title(): string {
    return TITLES[this.kind];
  }

  /** Wraps an unexpected error so the UI always has an AiServiceError to show. */
  static from(err: unknown, fallback = 'Something went wrong. Try again.'): AiServiceError {
    if (err instanceof AiServiceError) return err;
    return new AiServiceError('server', err instanceof Error && err.message ? err.message : fallback);
  }
}
