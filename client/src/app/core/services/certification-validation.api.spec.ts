import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AiServiceError } from '../models/ai-error';
import { CertificationValidationApi, VALIDATE_URL } from './certification-validation.api';

describe('CertificationValidationApi', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('uses the default (Copilot-first) validity endpoint', () => {
    expect(VALIDATE_URL).toBe('/api/certifications/validate');
  });

  it('posts the trimmed name and provider to the validate endpoint', async () => {
    const api = TestBed.inject(CertificationValidationApi);
    const result = firstValueFrom(api.validate({ title: ' Azure Fundamentals ', vendor: ' Microsoft ' }));

    const req = TestBed.inject(HttpTestingController).expectOne(VALIDATE_URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ title: 'Azure Fundamentals', vendor: 'Microsoft' });
    req.flush({ result: {}, provider: 'gemini', model: null, checkedAt: 'now' });

    expect((await result).provider).toBe('gemini');
  });

  it('emits an AiServiceError that keeps the server failure category', async () => {
    const api = TestBed.inject(CertificationValidationApi);
    const result = firstValueFrom(api.validate({ title: 'X', vendor: 'Y' }));

    TestBed.inject(HttpTestingController)
      .expectOne(VALIDATE_URL)
      .flush(
        {
          error: 'Certification check failed on all providers.',
          category: 'result',
          message: "The AI services responded, but their answers couldn't be used.",
          failures: [{ provider: 'gemini', category: 'result', reason: 'bad', message: 'Unexpected format.' }],
        },
        { status: 502, statusText: 'Bad Gateway' },
      );

    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiServiceError);
    expect((error as AiServiceError).kind).toBe('result');
    expect((error as AiServiceError).details[0].provider).toBe('Gemini');
  });

  it('uses check-specific wording for a 401', async () => {
    const api = TestBed.inject(CertificationValidationApi);
    const result = firstValueFrom(api.validate({ title: 'X', vendor: 'Y' }));
    TestBed.inject(HttpTestingController)
      .expectOne(VALIDATE_URL)
      .flush({ error: 'Sign in' }, { status: 401, statusText: 'Unauthorized' });

    await expect(result).rejects.toThrow(/Sign in again to check certifications/);
  });
});
