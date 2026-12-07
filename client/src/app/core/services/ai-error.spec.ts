import { HttpErrorResponse } from '@angular/common/http';
import { AiServiceError } from '../models/ai-error';
import { toAiServiceError } from './ai-error';

const copy = { badRequest: 'Fix the form.', unauthorized: 'Sign in again.' };

const failureBody = (category: 'api' | 'result' | 'mixed') => ({
  error: 'Certification check failed on all providers.',
  category,
  message: `Summary for ${category}.`,
  failures: [
    { provider: 'github-copilot', category: 'api', reason: 'Timed out', message: 'The AI service took too long to respond.' },
    { provider: 'gemini', category: 'result', reason: 'bad JSON', message: 'The AI returned an answer in an unexpected format.' },
  ],
});

describe('toAiServiceError', () => {
  it.each([
    [0, 'network', 'Connection problem', /Couldn't reach the server/],
    [400, 'request', 'Request problem', /Fix the form/],
    [401, 'auth', 'Signed out', /Sign in again/],
    [500, 'server', 'Server problem', /server ran into a problem/],
  ] as const)('maps status %i to a %s error', (status, kind, title, message) => {
    const error = toAiServiceError(new HttpErrorResponse({ status }), copy);
    expect(error).toBeInstanceOf(AiServiceError);
    expect(error.kind).toBe(kind);
    expect(error.title).toBe(title);
    expect(error.message).toMatch(message);
    expect(error.details).toEqual([]);
  });

  it.each([
    ['api', 'AI service problem'],
    ['result', 'AI answer problem'],
    ['mixed', 'AI service and answer problems'],
  ] as const)('keeps the server category %s from a 502 and lists each provider', (category, title) => {
    const error = toAiServiceError(new HttpErrorResponse({ status: 502, error: failureBody(category) }), copy);
    expect(error.kind).toBe(category);
    expect(error.title).toBe(title);
    expect(error.message).toBe(`Summary for ${category}.`);
    expect(error.details).toEqual([
      { provider: 'GitHub Copilot', category: 'api', message: 'The AI service took too long to respond.' },
      { provider: 'Gemini', category: 'result', message: 'The AI returned an answer in an unexpected format.' },
    ]);
  });

  it('never exposes the technical reasons', () => {
    const error = toAiServiceError(new HttpErrorResponse({ status: 502, error: failureBody('mixed') }), copy);
    expect(JSON.stringify(error.details)).not.toMatch(/bad JSON|Timed out/);
  });

  it('falls back to an API-level error for a 502 without the expected body', () => {
    const error = toAiServiceError(new HttpErrorResponse({ status: 502, error: 'Bad Gateway' }), copy);
    expect(error.kind).toBe('api');
    expect(error.details).toEqual([]);
  });
});

describe('AiServiceError.from', () => {
  it('passes AiServiceError through and wraps anything else as a server error', () => {
    const original = new AiServiceError('result', 'x');
    expect(AiServiceError.from(original)).toBe(original);
    expect(AiServiceError.from(new Error('boom')).kind).toBe('server');
    expect(AiServiceError.from('weird', 'Fallback.').message).toBe('Fallback.');
  });
});
