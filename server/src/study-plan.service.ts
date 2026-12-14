import {
  ModelOutputError,
  classifyError,
  summarizeFailures,
  type FailuresCategory,
  type ProviderFailure,
} from './ai-errors.js';
import type { StudyPlanProvider } from './providers/study-plan-provider.js';
import { learningCandidates, resolveLearningResources } from './learning-resources.js';
import type {
  CertificationValidation,
  CertificationValidationRequest,
  CertificationValidationResponse,
  ProviderName,
  StudyPlanRequest,
  StudyPlanResponse,
} from './schema.js';

export { describeError } from './ai-errors.js';

export class AllProvidersFailedError extends Error {
  /** Overall category: `api`, `result`, or `mixed` when providers failed in different ways. */
  readonly category: FailuresCategory;
  /** Plain-language summary for end users. */
  readonly userMessage: string;

  constructor(readonly failures: ProviderFailure[]) {
    super('All AI providers failed.');
    const summary = summarizeFailures(failures);
    this.category = summary.category;
    this.userMessage = summary.message;
  }

  /** The 502 response body. `failures[].reason` stays technical; `message` fields are for end users. */
  toResponseBody(error: string) {
    return { error, category: this.category, message: this.userMessage, failures: this.failures };
  }
}

/** Text the drafts must never contain: the model is told not to invent URLs, prices or statistics. */
const FORBIDDEN_DRAFT_PATTERNS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /https?:\/\/|\bwww\.[^\s]+\.[a-z]{2,}/i, label: 'a URL' },
  { pattern: /[$€£¥]\s?\d|\b\d+(?:[.,]\d+)?\s?(?:USD|EUR|GBP|dollars?|euros?)\b/i, label: 'a price' },
  { pattern: /\b\d+(?:\.\d+)?\s?(?:%|percent\b)/i, label: 'a percentage' },
];

const LIMITS = { title: 200, vendor: 100, shortDescription: 160, description: 4000, audience: 200, audiences: 20 };

/**
 * Checks a provider's validity result and makes it safe to prefill the form with.
 * Throws when a "valid" result is incomplete or its drafts contain invented facts, so the
 * fallback chain moves on to the next provider. Non-valid results are returned without drafts.
 */
export function sanitizeValidation(result: CertificationValidation): CertificationValidation {
  const suggestions = result.suggestions.map((s) => s.trim()).filter(Boolean).slice(0, 5);
  if (result.verdict !== 'valid') {
    return {
      ...result,
      canonicalTitle: '',
      canonicalVendor: '',
      shortDescription: '',
      description: '',
      intendedFor: [],
      suggestions: suggestions.map((s) => clamp(s, LIMITS.title)),
    };
  }

  const canonicalTitle = result.canonicalTitle.trim();
  const canonicalVendor = result.canonicalVendor.trim();
  const shortDescription = result.shortDescription.trim();
  const description = result.description.trim();
  const intendedFor = result.intendedFor.map((s) => s.trim()).filter(Boolean);
  if (!canonicalTitle || !canonicalVendor || !shortDescription || !description || intendedFor.length === 0) {
    throw new ModelOutputError('incomplete', 'Returned a valid verdict with incomplete details.');
  }

  for (const text of [shortDescription, description, ...intendedFor]) {
    const hit = FORBIDDEN_DRAFT_PATTERNS.find(({ pattern }) => pattern.test(text));
    if (hit) throw new ModelOutputError('forbidden-content', `Draft text contained ${hit.label}, which is not allowed.`);
  }

  return {
    ...result,
    canonicalTitle: clamp(canonicalTitle, LIMITS.title),
    canonicalVendor: clamp(canonicalVendor, LIMITS.vendor),
    shortDescription: clamp(shortDescription, LIMITS.shortDescription),
    description: clamp(description, LIMITS.description),
    intendedFor: intendedFor.slice(0, LIMITS.audiences).map((s) => clamp(s, LIMITS.audience)),
    suggestions: [],
  };
}

/** Shortens text to `max` characters at a word boundary, ending with an ellipsis. */
export function clamp(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Puts the preferred provider(s) first and keeps the rest in their configured order. */
function orderProviders(providers: readonly StudyPlanProvider[], preferred?: ProviderName): readonly StudyPlanProvider[] {
  if (!preferred) return providers;
  return [...providers.filter((p) => p.name === preferred), ...providers.filter((p) => p.name !== preferred)];
}

/**
 * Runs AI tasks across the providers in order (Copilot first, then Gemini) and returns the first success.
 */
export class StudyPlanService {
  constructor(private readonly providers: readonly StudyPlanProvider[]) {}

  async generate(request: StudyPlanRequest): Promise<StudyPlanResponse> {
    const { value, ...meta } = await this.runWithFallback('study-plan', (p) => p.generate(request));
    const resources = resolveLearningResources(value.resources, learningCandidates(request));
    return { plan: { ...value, resources }, ...meta, generatedAt: new Date().toISOString() };
  }

  /**
   * Checks that a certification is real. `preferredProvider` moves that provider to the front of the
   * chain for this call only (e.g. `'gemini'` = Gemini first, the others as fallback).
   */
  async validateCertification(
    request: CertificationValidationRequest,
    preferredProvider?: ProviderName,
  ): Promise<CertificationValidationResponse> {
    const { value, ...meta } = await this.runWithFallback(
      'certification-check',
      async (p) => {
        const { webSearch, ...validation } = await p.validateCertification(request);
        return { result: sanitizeValidation(validation), webSearch: webSearch ?? { used: false, sources: [] } };
      },
      preferredProvider,
    );
    return { ...value, ...meta, checkedAt: new Date().toISOString() };
  }

  private async runWithFallback<T>(
    task: string,
    call: (provider: StudyPlanProvider) => Promise<T>,
    preferredProvider?: ProviderName,
  ): Promise<{ value: T; provider: ProviderName; model: string | null; fallbackReason?: string }> {
    const failures: ProviderFailure[] = [];

    for (const provider of orderProviders(this.providers, preferredProvider)) {
      try {
        const value = await call(provider);
        return {
          value,
          provider: provider.name,
          model: provider.model,
          fallbackReason: failures.length
            ? failures.map((f) => `${f.provider}: ${f.reason}`).join(' | ')
            : undefined,
        };
      } catch (err) {
        const failure = { provider: provider.name, ...classifyError(err) };
        console.warn(`[${task}] ${provider.name} failed (${failure.category} level): ${failure.reason}`);
        failures.push(failure);
      }
    }

    throw new AllProvidersFailedError(failures);
  }

  async dispose(): Promise<void> {
    await Promise.allSettled(this.providers.map((p) => p.dispose?.()));
  }
}
