import { ApiError } from '@google/genai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllProvidersFailedError, StudyPlanService, clamp, describeError } from './study-plan.service.js';
import { sampleValidation, stubProvider, validRequest, validValidationRequest } from './test/helpers.js';

describe('clamp', () => {
  it('leaves short text alone', () => {
    expect(clamp('short text', 160)).toBe('short text');
  });

  it('cuts long text at a word boundary within the limit', () => {
    const result = clamp('word '.repeat(50).trim(), 40);
    expect(result.length).toBeLessThanOrEqual(40);
    expect(result).toMatch(/word…$/);
  });
});

describe('describeError', () => {
  it.each([
    [400, 'API key not valid. Please pass a valid API key.', 'Gemini rejected the API key (check GEMINI_API_KEY).'],
    [401, 'unauthenticated', 'Gemini authentication failed (check GEMINI_API_KEY or Vertex AI credentials).'],
    [403, 'permission denied', 'Gemini authentication failed (check GEMINI_API_KEY or Vertex AI credentials).'],
    [404, 'model not found', 'Gemini model not found (check GEMINI_MODEL).'],
    [429, 'resource exhausted', 'Rate limited or out of quota on the Gemini API.'],
    [500, 'backend error', 'Gemini API error 500: backend error'],
  ])('maps Gemini ApiError %i', (status, message, expected) => {
    expect(describeError(new ApiError({ status, message }))).toBe(expected);
  });

  it('maps a TimeoutError', () => {
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    expect(describeError(err)).toBe('Timed out (AI_TIMEOUT_MS).');
  });

  it('uses the message of a plain Error', () => {
    expect(describeError(new Error('something broke'))).toBe('something broke');
  });

  it('stringifies non-Error values', () => {
    expect(describeError('raw string')).toBe('raw string');
  });

  it('truncates long messages to 300 characters plus an ellipsis', () => {
    const result = describeError(new Error('x'.repeat(500)));
    expect(result).toBe(`${'x'.repeat(300)}…`);
  });
});

describe('StudyPlanService', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it('tries providers in order and stops at the first success', async () => {
    const first = stubProvider('github-copilot', { error: new Error('nope') });
    const second = stubProvider('gemini', {});
    const third = stubProvider('gemini', {}, 'never-called');

    const result = await new StudyPlanService([first, second, third]).generate(validRequest());

    expect(result.provider).toBe('gemini');
    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(1);
    expect(third.calls).toHaveLength(0);
  });

  it('throws AllProvidersFailedError with every failure in order', async () => {
    const service = new StudyPlanService([
      stubProvider('github-copilot', { error: new Error('a') }),
      stubProvider('gemini', { error: new Error('b') }),
    ]);

    const error = await service.generate(validRequest()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AllProvidersFailedError);
    expect((error as AllProvidersFailedError).failures).toEqual([
      { provider: 'github-copilot', category: 'api', reason: 'a', message: expect.any(String) },
      { provider: 'gemini', category: 'api', reason: 'b', message: expect.any(String) },
    ]);
    expect((error as AllProvidersFailedError).category).toBe('api');
  });

  describe('validateCertification', () => {
    it('returns the first provider result with metadata', async () => {
      const first = stubProvider('github-copilot', {});
      const second = stubProvider('gemini', {});

      const response = await new StudyPlanService([first, second]).validateCertification(validValidationRequest());

      expect(response).toMatchObject({ result: sampleValidation(), provider: 'github-copilot', model: 'github-copilot-test-model' });
      expect(response.fallbackReason).toBeUndefined();
      expect(Number.isNaN(Date.parse(response.checkedAt))).toBe(false);
      expect(first.validationCalls).toEqual([validValidationRequest()]);
      expect(second.validationCalls).toHaveLength(0);
    });

    it('passes through Google Search grounding from the provider', async () => {
      const webSearch = { used: true, sources: [{ title: 'Official page', url: 'https://example.com/cert' }] };
      const service = new StudyPlanService([stubProvider('gemini', { validation: { ...sampleValidation(), webSearch } })]);

      const response = await service.validateCertification(validValidationRequest());
      expect(response.webSearch).toEqual(webSearch);
      expect(response.result).toEqual(sampleValidation());
      expect(response.result).not.toHaveProperty('webSearch');
    });

    it('reports no web search for providers without it', async () => {
      const response = await new StudyPlanService([stubProvider('github-copilot', {})]).validateCertification(
        validValidationRequest(),
      );
      expect(response.webSearch).toEqual({ used: false, sources: [] });
    });

    it('falls back when the primary provider fails', async () => {
      const service = new StudyPlanService([
        stubProvider('github-copilot', { validationError: new Error('copilot down') }),
        stubProvider('gemini', {}),
      ]);

      const response = await service.validateCertification(validValidationRequest());
      expect(response.provider).toBe('gemini');
      expect(response.fallbackReason).toBe('github-copilot: copilot down');
    });

    it.each([
      ['a URL', { description: 'See https://example.com/exam for details.' }],
      ['a price', { shortDescription: 'An exam that costs $99.' }],
      ['a percentage', { description: 'You need 70% to pass.' }],
      ['incomplete details', { intendedFor: [] }],
    ])('rejects a valid draft containing %s and falls back to the next provider', async (label, draft) => {
      const service = new StudyPlanService([
        stubProvider('github-copilot', { validation: sampleValidation(draft) }),
        stubProvider('gemini', {}),
      ]);

      const response = await service.validateCertification(validValidationRequest());
      expect(response.provider).toBe('gemini');
      expect(response.result).toEqual(sampleValidation());
      expect(response.fallbackReason).toMatch(label === 'incomplete details' ? /incomplete/ : new RegExp(label));
    });

    it('throws AllProvidersFailedError when every draft is rejected', async () => {
      const bad = sampleValidation({ description: 'Visit www.example.com today.' });
      const service = new StudyPlanService([
        stubProvider('github-copilot', { validation: bad }),
        stubProvider('gemini', { validation: bad }),
      ]);

      const error = await service.validateCertification(validValidationRequest()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AllProvidersFailedError);
      const failed = error as AllProvidersFailedError;
      expect(failed.failures.map((f) => [f.provider, f.category])).toEqual([
        ['github-copilot', 'result'],
        ['gemini', 'result'],
      ]);
      expect(failed.category).toBe('result');
      expect(failed.failures[0].message).toMatch(/isn't allowed to invent/);
    });

    it('clears drafts on a non-valid verdict and keeps suggestions', async () => {
      const service = new StudyPlanService([
        stubProvider('github-copilot', {
          validation: sampleValidation({
            verdict: 'not_found',
            reason: 'No such credential.',
            description: 'Made up text with https://example.com',
            suggestions: [' Microsoft Certified: Azure Fundamentals ', ''],
          }),
        }),
      ]);

      const { result } = await service.validateCertification(validValidationRequest());
      expect(result).toMatchObject({
        verdict: 'not_found',
        canonicalTitle: '',
        shortDescription: '',
        description: '',
        intendedFor: [],
        suggestions: ['Microsoft Certified: Azure Fundamentals'],
      });
    });
  });

  it('dispose() calls every provider dispose, even if one rejects', async () => {
    const disposed: string[] = [];
    const a = { ...stubProvider('github-copilot', {}), dispose: async () => void disposed.push('a') };
    const b = { ...stubProvider('gemini', {}), dispose: () => Promise.reject(new Error('fail')) };
    const c = { ...stubProvider('gemini', {}), dispose: async () => void disposed.push('c') };

    await expect(new StudyPlanService([a, b, c]).dispose()).resolves.toBeUndefined();
    expect(disposed).toEqual(['a', 'c']);
  });
});
