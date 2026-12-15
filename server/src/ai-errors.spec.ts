import { ApiError } from '@google/genai';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { ModelOutputError, classifyError, summarizeFailures, toCopilotResultError } from './ai-errors.js';

describe('classifyError', () => {
  it.each([
    [new ApiError({ status: 401, message: 'unauthenticated' }), /rejected the server's credentials/],
    [new ApiError({ status: 400, message: 'API key not valid.' }), /rejected the server's credentials/],
    [new ApiError({ status: 404, message: 'model not found' }), /model isn't available/],
    [new ApiError({ status: 429, message: 'resource exhausted' }), /busy or out of quota/],
    [new ApiError({ status: 503, message: 'unavailable' }), /temporary problem/],
    [new ApiError({ status: 422, message: 'bad' }), /rejected the request/],
    [Object.assign(new Error('aborted'), { name: 'TimeoutError' }), /took too long/],
    [new Error('Timeout after 30000ms waiting for the structured response'), /took too long/],
    [new Error('spawn ENOENT'), /couldn't be reached/],
  ])('treats %o as an API-level failure', (err, message) => {
    const result = classifyError(err);
    expect(result.category).toBe('api');
    expect(result.message).toMatch(message);
  });

  it.each([
    ['blocked', /safety filters/],
    ['truncated', /cut off/],
    ['format', /unexpected format/],
    ['incomplete', /missing required details/],
    ['forbidden-content', /isn't allowed to invent/],
  ] as const)('treats a %s model output as a result-level failure', (problem, message) => {
    const result = classifyError(new ModelOutputError(problem, 'technical detail'));
    expect(result).toEqual({ category: 'result', reason: 'technical detail', message: expect.stringMatching(message) });
  });

  it('reports a Copilot SDK timeout with the timeout reason', () => {
    expect(classifyError(new Error('Timeout after 120000ms waiting for session.idle')).reason).toBe('Timed out (AI_TIMEOUT_MS).');
  });
});

describe('summarizeFailures', () => {
  it.each([
    [['api', 'api'], 'api'],
    [['result', 'result'], 'result'],
    [['api', 'result'], 'mixed'],
  ] as const)('summarizes %o as %s', (categories, expected) => {
    const summary = summarizeFailures(categories.map((category) => ({ category })));
    expect(summary.category).toBe(expected);
    expect(summary.message.length).toBeGreaterThan(0);
  });
});

describe('toCopilotResultError', () => {
  it('turns schema, JSON and empty-answer errors into result-level errors', () => {
    const zodError = z.object({ a: z.string() }).safeParse({}).error;
    for (const err of [
      zodError,
      new SyntaxError('Unexpected token'),
      new Error('The requested run completed without a structured assistant response.'),
    ]) {
      expect(toCopilotResultError(err)).toBeInstanceOf(ModelOutputError);
    }
  });

  it('leaves other errors as they are', () => {
    const err = new Error('Not authenticated');
    expect(toCopilotResultError(err)).toBe(err);
  });
});
