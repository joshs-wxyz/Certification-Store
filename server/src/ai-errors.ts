import { ApiError as GeminiApiError } from '@google/genai';
import { z } from 'zod';

/**
 * Where a provider failure happened:
 * - `api`: the AI service itself could not be used (credentials, quota, timeout, outage, network).
 * - `result`: the service answered, but the answer could not be used (blocked, cut off, wrong format,
 *   or it broke the content rules).
 */
export type FailureCategory = 'api' | 'result';

/** Summary category for a request where every provider failed. */
export type FailuresCategory = FailureCategory | 'mixed';

export type ModelOutputProblem = 'blocked' | 'truncated' | 'format' | 'incomplete' | 'forbidden-content';

const RESULT_MESSAGES: Record<ModelOutputProblem, string> = {
  blocked: "The AI declined to answer this request because of its safety filters. Try rewording it.",
  truncated: "The AI's answer was cut off before it finished. Try again.",
  format: 'The AI returned an answer in an unexpected format. Try again.',
  incomplete: "The AI's answer was missing required details. Try again.",
  'forbidden-content':
    "The AI's answer included details it isn't allowed to invent (such as links, prices or percentages), so it was discarded.",
};

/** Thrown by providers (and the result checks) when the model answered but the answer can't be used. */
export class ModelOutputError extends Error {
  override readonly name = 'ModelOutputError';

  constructor(
    readonly problem: ModelOutputProblem,
    /** Technical detail for logs and `reason`; must not contain secrets. */
    message: string,
  ) {
    super(message);
  }

  get userMessage(): string {
    return RESULT_MESSAGES[this.problem];
  }
}

export interface ProviderFailure {
  provider: string;
  category: FailureCategory;
  /** Short technical reason (safe to show developers; never contains secrets). */
  reason: string;
  /** Plain-language explanation for end users. */
  message: string;
}

/** Short, non-sensitive description of a provider error for logs and the API response. */
export function describeError(err: unknown): string {
  if (err instanceof GeminiApiError) {
    if (err.status === 400 && /api key/i.test(err.message)) return 'Gemini rejected the API key (check GEMINI_API_KEY).';
    if (err.status === 401 || err.status === 403) return 'Gemini authentication failed (check GEMINI_API_KEY or Vertex AI credentials).';
    if (err.status === 404) return 'Gemini model not found (check GEMINI_MODEL).';
    if (err.status === 429) return 'Rate limited or out of quota on the Gemini API.';
    return `Gemini API error ${err.status}: ${truncate(err.message)}`;
  }
  if (isTimeout(err)) return 'Timed out (AI_TIMEOUT_MS).';
  if (err instanceof Error) return truncate(err.message);
  return truncate(String(err));
}

/** Plain-language message for an error that happened while calling the AI service. */
function apiUserMessage(err: unknown): string {
  if (err instanceof GeminiApiError) {
    if (err.status === 401 || err.status === 403 || (err.status === 400 && /api key/i.test(err.message))) {
      return "The AI service rejected the server's credentials. An administrator needs to check the configuration.";
    }
    if (err.status === 404) return "The configured AI model isn't available. An administrator needs to check the model setting.";
    if (err.status === 429) return 'The AI service is busy or out of quota. Try again in a few minutes.';
    if (err.status >= 500) return 'The AI service had a temporary problem. Try again shortly.';
    return 'The AI service rejected the request.';
  }
  if (isTimeout(err)) return 'The AI service took too long to respond. Try again.';
  return "The AI service couldn't be reached or failed to start.";
}

/** Sorts an error into API level or result level, with a technical reason and a user-facing message. */
export function classifyError(err: unknown): Omit<ProviderFailure, 'provider'> {
  const reason = describeError(err);
  if (err instanceof ModelOutputError) return { category: 'result', reason, message: err.userMessage };
  return { category: 'api', reason, message: apiUserMessage(err) };
}

/** Overall category when every provider failed. */
export function summarizeFailures(failures: readonly Pick<ProviderFailure, 'category'>[]): {
  category: FailuresCategory;
  message: string;
} {
  const categories = new Set(failures.map((f) => f.category));
  if (categories.size === 1 && categories.has('result')) {
    return { category: 'result', message: "The AI services responded, but their answers couldn't be used." };
  }
  if (categories.size === 1 && categories.has('api')) {
    return { category: 'api', message: "The AI services couldn't be reached or rejected the request." };
  }
  if (categories.size === 0) return { category: 'api', message: 'No AI service is configured.' };
  return { category: 'mixed', message: "One AI service was unavailable and another gave an answer that couldn't be used." };
}

/**
 * Converts the errors the Copilot SDK throws for an unusable structured answer into ModelOutputError.
 * Everything else (start-up, auth, timeouts, session errors) is left as an API-level error.
 */
export function toCopilotResultError(err: unknown): unknown {
  if (err instanceof z.ZodError) return new ModelOutputError('format', 'Copilot output did not match the schema.');
  if (err instanceof SyntaxError) return new ModelOutputError('format', 'Copilot returned invalid JSON.');
  if (err instanceof Error && /without a structured assistant response|non-assistant response/i.test(err.message)) {
    return new ModelOutputError('format', `Copilot: ${err.message}`);
  }
  return err;
}

function isTimeout(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // AbortSignal.timeout (Gemini) or the Copilot SDK's own wait timeout.
  return err.name === 'TimeoutError' || /^Timeout after \d+ms/.test(err.message);
}

function truncate(message: string, max = 300): string {
  return message.length > max ? `${message.slice(0, max)}…` : message;
}
