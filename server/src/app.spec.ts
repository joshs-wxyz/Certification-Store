import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHealthDiagnostics } from './app.js';
import { buildUserPrompt } from './prompt.js';
import { StudyPlanSchema, type StudyPlanRequest } from './schema.js';
import {
  postJson,
  samplePlan,
  sampleValidation,
  startApp,
  stubProvider,
  testConfig,
  validRequest,
  validValidationRequest,
} from './test/helpers.js';

const UNREACHABLE = "The AI service couldn't be reached or failed to start.";

type Running = Awaited<ReturnType<typeof startApp>>;

let running: Running | undefined;

async function start(...args: Parameters<typeof startApp>) {
  running = await startApp(...args);
  return running.url;
}

beforeEach(() => {
  // The service and error handler log failures; keep test output clean.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  await running?.close();
  running = undefined;
  vi.restoreAllMocks();
});

describe('GET /api/health', () => {
  it('returns only { status: "ok" } in production', async () => {
    const url = await start({ providers: [], config: testConfig({ isDev: false }) });
    const res = await fetch(`${url}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('returns provider diagnostics in dev', async () => {
    const url = await start({ providers: [], config: testConfig({ isDev: true }) });
    const body = await (await fetch(`${url}/api/health`)).json();
    expect(body).toEqual({
      status: 'ok',
      providers: {
        'github-copilot': { order: 1, tokenConfigured: false, model: 'runtime default' },
        gemini: {
          order: 2,
          apiKeyConfigured: false,
          vertexAi: false,
          model: 'gemini-test-model',
          searchGroundingForChecks: true,
        },
      },
    });
  });

  it('never includes credential values, only booleans', async () => {
    const config = testConfig({
      isDev: true,
      copilot: { githubToken: 'GH-SECRET-VALUE', model: 'copilot-model' },
      gemini: { apiKey: 'GEMINI-SECRET-VALUE', model: 'gemini-model', usesVertexAi: false, searchGrounding: true },
    });
    const url = await start({ providers: [], config, env: { GOOGLE_API_KEY: 'GOOGLE-SECRET-VALUE' } });
    const res = await fetch(`${url}/api/health`);
    const text = await res.text();

    expect(text).not.toMatch(/SECRET-VALUE/);
    const body = JSON.parse(text);
    expect(body.providers['github-copilot'].tokenConfigured).toBe(true);
    expect(body.providers.gemini.apiKeyConfigured).toBe(true);
  });

  it('counts GOOGLE_API_KEY as a configured Gemini key', () => {
    const diagnostics = buildHealthDiagnostics(testConfig(), { GOOGLE_API_KEY: 'x' });
    expect(diagnostics.gemini.apiKeyConfigured).toBe(true);
  });
});

describe('POST /api/study-plan', () => {
  it('exports a Copilot-compatible resource schema with a required ID', () => {
    expect(StudyPlanSchema.toJSONSchema()).toHaveProperty('properties.resources.items', expect.objectContaining({
      required: ['title', 'type', 'note', 'resourceId'],
    }));
  });

  it('returns the primary provider plan', async () => {
    const plan = samplePlan();
    plan.resources[0].resourceId = 'vendor-training';
    const copilot = stubProvider('github-copilot', { plan });
    const gemini = stubProvider('gemini', {});
    const url = await start({ providers: [copilot, gemini] });

    const res = await postJson(`${url}/api/study-plan`, validRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ provider: 'github-copilot', model: 'github-copilot-test-model' });
    expect(body.plan).toEqual({
      ...plan,
      resources: [{
        title: 'Microsoft Learn Training', type: 'official-docs', note: 'Start here.',
        url: 'https://learn.microsoft.com/en-us/training/',
      }],
    });
    expect(body.fallbackReason).toBeUndefined();
    expect(Number.isNaN(Date.parse(body.generatedAt))).toBe(false);
    expect(copilot.calls).toEqual([validRequest()]);
    expect(gemini.calls).toHaveLength(0);
  });

  it('falls back to the next provider and reports why', async () => {
    const url = await start({
      providers: [stubProvider('github-copilot', { error: new Error('copilot down') }), stubProvider('gemini', {})],
    });

    const res = await postJson(`${url}/api/study-plan`, validRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.provider).toBe('gemini');
    expect(body.model).toBe('gemini-test-model');
    expect(body.fallbackReason).toBe('github-copilot: copilot down');
    expect(body.plan.resources[0].url).toBe('https://learn.microsoft.com/en-us/training/');
  });

  it('uses the supplied link for an unsupported vendor without linking unknown IDs', async () => {
    const request = validRequest();
    request.certification.vendor = 'Example issuer';
    request.preferences.learningUrl = 'https://example.org/study';
    const prompt = buildUserPrompt(request);
    expect(prompt).toContain('"id":"provided-resource"');
    expect(prompt).not.toContain(request.preferences.learningUrl);

    const plan = samplePlan();
    plan.resources[0].resourceId = 'vendor-training';
    const url = await start({ providers: [stubProvider('github-copilot', { plan })] });
    const res = await postJson(`${url}/api/study-plan`, request);
    expect(res.status).toBe(200);
    const { plan: result } = await res.json();
    expect(result.resources[0].url).toBe(request.preferences.learningUrl);
    expect(result.resources[1]).toEqual({ title: 'Official docs', type: 'official-docs', note: 'Start here.' });
  });

  it('returns 502 with every failure when all providers fail', async () => {
    const url = await start({
      providers: [
        stubProvider('github-copilot', { error: new Error('copilot down') }),
        stubProvider('gemini', { error: new Error('gemini down') }),
      ],
    });

    const res = await postJson(`${url}/api/study-plan`, validRequest());
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: 'Study plan generation failed on all providers.',
      category: 'api',
      message: "The AI services couldn't be reached or rejected the request.",
      failures: [
        { provider: 'github-copilot', category: 'api', reason: 'copilot down', message: UNREACHABLE },
        { provider: 'gemini', category: 'api', reason: 'gemini down', message: UNREACHABLE },
      ],
    });
  });

  it.each([
    ['missing description', (r: any) => delete r.certification.description],
    ['empty title', (r: any) => (r.certification.title = '')],
    ['weeks = 0', (r: any) => (r.preferences.weeks = 0)],
    ['weeks = 27', (r: any) => (r.preferences.weeks = 27)],
    ['hoursPerWeek = 41', (r: any) => (r.preferences.hoursPerWeek = 41)],
    ['fractional weeks', (r: any) => (r.preferences.weeks = 1.5)],
    ['unknown experienceLevel', (r: any) => (r.preferences.experienceLevel = 'expert')],
    ['too many intendedFor entries', (r: any) => (r.certification.intendedFor = Array(21).fill('x'))],
    ['non-HTTPS learning URL', (r: StudyPlanRequest) => (r.preferences.learningUrl = 'http://example.org/study')],
    ['learning URL with credentials', (r: StudyPlanRequest) => (r.preferences.learningUrl = 'https://user@example.org/study')],
  ])('returns 400 for an invalid request: %s', async (_label, mutate) => {
    const provider = stubProvider('github-copilot', {});
    const url = await start({ providers: [provider] });
    const request = validRequest();
    mutate(request);

    const res = await postJson(`${url}/api/study-plan`, request);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid request');
    expect(Array.isArray(body.issues)).toBe(true);
    expect(provider.calls).toHaveLength(0);
  });

  it('accepts the boundary values', async () => {
    const url = await start({ providers: [stubProvider('github-copilot', {})] });
    const request = validRequest();
    request.preferences = { experienceLevel: 'advanced', weeks: 26, hoursPerWeek: 40 };
    delete request.certification.vendor;
    delete request.certification.level;

    const res = await postJson(`${url}/api/study-plan`, request);
    expect(res.status).toBe(200);
  });

  it('returns 400 when the body is not JSON', async () => {
    const url = await start({ providers: [stubProvider('github-copilot', {})] });
    const res = await fetch(`${url}/api/study-plan`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hello',
    });
    expect(res.status).toBe(400);
  });

  it('returns 400 (not 500) for malformed JSON', async () => {
    const url = await start({ providers: [stubProvider('github-copilot', {})] });
    const res = await fetch(`${url}/api/study-plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"certification": ',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Malformed request body.' });
  });

  it('returns 413 (not 500) for a body over 32 kB', async () => {
    const url = await start({ providers: [stubProvider('github-copilot', {})] });
    const request = validRequest();
    request.preferences.focusNotes = 'x'.repeat(40 * 1024);

    const res = await postJson(`${url}/api/study-plan`, request);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'Request body too large (limit 32 kB).' });
  });

  it('returns a generic 500 for unexpected errors, without internal details', async () => {
    const url = await start({
      providers: [],
      studyPlans: { generate: () => Promise.reject(new Error('internal detail: db password=hunter2')) },
    });

    const res = await postJson(`${url}/api/study-plan`, validRequest());
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'Internal server error' });
    expect(text).not.toMatch(/hunter2|internal detail/);
  });
});

describe('account authentication', () => {
  it('creates an account and restores and clears its session', async () => {
    const url = await start({ providers: [] });
    const registration = await postJson(`${url}/api/auth/register`, {
      name: 'Jordan Lee',
      email: 'Jordan@example.com',
      password: 'a-secure-password',
    });

    expect(registration.status).toBe(201);
    expect(registration.headers.get('set-cookie')).toMatch(/cs_session=.*HttpOnly/);
    const { user } = await registration.json();
    expect(user).toMatchObject({ name: 'Jordan Lee', email: 'jordan@example.com' });
    expect(user.passwordHash).toBeUndefined();

    const cookie = registration.headers.get('set-cookie')!;
    const restored = await fetch(`${url}/api/auth/me`, { headers: { cookie } });
    expect(restored.status).toBe(200);
    expect(await restored.json()).toEqual({ user });

    const signedOut = await fetch(`${url}/api/auth/logout`, { method: 'POST', headers: { cookie } });
    expect(signedOut.status).toBe(204);
    const afterLogout = await fetch(`${url}/api/auth/me`, { headers: { cookie } });
    expect(afterLogout.status).toBe(401);
  });

  it('rejects duplicate email addresses regardless of case', async () => {
    const url = await start({ providers: [] });
    const account = { name: 'Jordan', email: 'jordan@example.com', password: 'a-secure-password' };
    expect((await postJson(`${url}/api/auth/register`, account)).status).toBe(201);

    const duplicate = await postJson(`${url}/api/auth/register`, { ...account, email: 'JORDAN@example.com' });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({ error: 'An account with this email already exists.' });
  });

  it('accepts valid credentials and rejects invalid credentials', async () => {
    const url = await start({ providers: [] });
    await postJson(`${url}/api/auth/register`, {
      name: 'Jordan',
      email: 'jordan@example.com',
      password: 'a-secure-password',
    });

    const invalid = await postJson(`${url}/api/auth/login`, {
      email: 'jordan@example.com',
      password: 'wrong-password',
    });
    expect(invalid.status).toBe(401);

    const login = await postJson(`${url}/api/auth/login`, {
      email: 'JORDAN@example.com',
      password: 'a-secure-password',
    });
    expect(login.status).toBe(200);
    expect((await login.json()).user.email).toBe('jordan@example.com');
  });

  it('validates account input without writing an account', async () => {
    const url = await start({ providers: [] });
    const response = await postJson(`${url}/api/auth/register`, {
      name: '',
      email: 'not-an-email',
      password: 'short',
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Invalid registration details.');
  });
});

describe('account certification catalogs', () => {
  const firstCertification = {
    id: 'aws-associate-1',
    title: 'AWS Associate',
    vendor: 'AWS',
    level: 'Associate',
    shortDescription: 'Cloud architecture',
    description: 'Design cloud solutions.',
    intendedFor: ['Cloud engineers'],
    createdAt: '2026-10-10T12:00:00.000Z',
  };

  it('stores certifications under the authenticated account and isolates other accounts', async () => {
    const url = await start({ providers: [] });
    const first = await postJson(`${url}/api/auth/register`, {
      name: 'Jordan',
      email: 'jordan@example.com',
      password: 'a-secure-password',
    });
    const firstCookie = first.headers.get('set-cookie')!;

    const saved = await postJson(`${url}/api/certifications`, firstCertification);
    // Account writes require the session cookie.
    const savedWithSession = await fetch(`${url}/api/certifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: firstCookie },
      body: JSON.stringify(firstCertification),
    });
    expect(saved.status).toBe(401);
    await saved.json();
    expect(savedWithSession.status).toBe(201);
    expect(await savedWithSession.json()).toEqual({ certification: firstCertification });

    const firstCatalog = await fetch(`${url}/api/certifications`, { headers: { cookie: firstCookie } });
    expect((await firstCatalog.json()).certifications).toEqual([firstCertification]);

    const second = await postJson(`${url}/api/auth/register`, {
      name: 'Casey',
      email: 'casey@example.com',
      password: 'another-secure-password',
    });
    const secondCookie = second.headers.get('set-cookie')!;
    const secondCatalog = await fetch(`${url}/api/certifications`, { headers: { cookie: secondCookie } });
    expect((await secondCatalog.json()).certifications).toEqual([]);

    const deleteWithOtherAccount = await fetch(`${url}/api/certifications/${firstCertification.id}`, {
      method: 'DELETE',
      headers: { cookie: secondCookie },
    });
    expect(deleteWithOtherAccount.status).toBe(204);
    const firstCatalogAfter = await fetch(`${url}/api/certifications`, { headers: { cookie: firstCookie } });
    expect((await firstCatalogAfter.json()).certifications).toEqual([firstCertification]);

    const deleteWithOwner = await fetch(`${url}/api/certifications/${firstCertification.id}`, {
      method: 'DELETE',
      headers: { cookie: firstCookie },
    });
    expect(deleteWithOwner.status).toBe(204);
    const emptyCatalog = await fetch(`${url}/api/certifications`, { headers: { cookie: firstCookie } });
    expect((await emptyCatalog.json()).certifications).toEqual([]);
  });

  it('refuses to delete a certification without a signed-in session', async () => {
    const url = await start({ providers: [] });
    const registration = await postJson(`${url}/api/auth/register`, {
      name: 'Jordan',
      email: 'jordan@example.com',
      password: 'a-secure-password',
    });
    const cookie = registration.headers.get('set-cookie')!;
    await fetch(`${url}/api/certifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(firstCertification),
    });

    const anonymous = await fetch(`${url}/api/certifications/${firstCertification.id}`, { method: 'DELETE' });
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toEqual({ error: 'Sign in to remove certifications from your account.' });

    const catalog = await fetch(`${url}/api/certifications`, { headers: { cookie } });
    expect((await catalog.json()).certifications).toEqual([firstCertification]);
  });

  it('keeps the unverified flag on manually added certifications', async () => {
    const url = await start({ providers: [] });
    const registration = await postJson(`${url}/api/auth/register`, {
      name: 'Jordan',
      email: 'jordan@example.com',
      password: 'a-secure-password',
    });
    const cookie = registration.headers.get('set-cookie')!;
    const manual = { ...firstCertification, id: 'manual-1', unverified: true };
    const saved = await fetch(`${url}/api/certifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(manual),
    });
    expect(saved.status).toBe(201);

    const catalog = await fetch(`${url}/api/certifications`, { headers: { cookie } });
    expect((await catalog.json()).certifications).toEqual([manual]);
  });

  it('rejects invalid certification data', async () => {
    const url = await start({ providers: [] });
    const registration = await postJson(`${url}/api/auth/register`, {
      name: 'Jordan',
      email: 'jordan@example.com',
      password: 'a-secure-password',
    });
    const response = await fetch(`${url}/api/certifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: registration.headers.get('set-cookie')! },
      body: JSON.stringify({ ...firstCertification, level: 'Unspecified' }),
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('Invalid certification.');
  });

  it('saves and unsaves certifications without removing them from the account catalog', async () => {
    const url = await start({ providers: [] });
    const registration = await postJson(`${url}/api/auth/register`, {
      name: 'Jordan', email: 'jordan@example.com', password: 'a-secure-password',
    });
    const cookie = registration.headers.get('set-cookie')!;
    const headers = { 'content-type': 'application/json', cookie };
    expect((await fetch(`${url}/api/certifications`, {
      method: 'POST', headers, body: JSON.stringify(firstCertification),
    })).status).toBe(201);

    const endpoint = `${url}/api/certifications/${firstCertification.id}/saved`;
    for (const saved of [true, true, false]) {
      const response = await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify({ saved }) });
      expect(response.status).toBe(204);
      const catalog = await fetch(`${url}/api/certifications`, { headers: { cookie } });
      expect((await catalog.json()).certifications).toEqual([
        { ...firstCertification, ...(saved ? { saved: true } : {}) },
      ]);
    }
  });

  it('validates bookmark changes and prevents anonymous or cross-account changes', async () => {
    const url = await start({ providers: [] });
    const register = (email: string) => postJson(`${url}/api/auth/register`, {
      name: 'Test', email, password: 'a-secure-password',
    });
    const first = await register('first@example.com');
    const second = await register('second@example.com');
    const firstCookie = first.headers.get('set-cookie')!;
    const secondCookie = second.headers.get('set-cookie')!;
    for (const cookie of [firstCookie, secondCookie]) {
      expect((await fetch(`${url}/api/certifications`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify(firstCertification),
      })).status).toBe(201);
    }
    const endpoint = `${url}/api/certifications/${firstCertification.id}/saved`;
    const update = (target: string, body: unknown, cookie?: string) => fetch(target, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
    expect((await update(endpoint, { saved: true })).status).toBe(401);
    expect((await update(endpoint, { saved: 'true' }, firstCookie)).status).toBe(400);
    expect((await update(endpoint, {}, firstCookie)).status).toBe(400);
    expect((await update(`${url}/api/certifications/missing/saved`, { saved: true }, firstCookie)).status).toBe(404);
    expect((await update(endpoint, { saved: true }, firstCookie)).status).toBe(204);

    const secondCatalog = await fetch(`${url}/api/certifications`, { headers: { cookie: secondCookie } });
    expect((await secondCatalog.json()).certifications).toEqual([firstCertification]);
    expect((await update(endpoint, { saved: false }, secondCookie)).status).toBe(204);
    const firstCatalog = await fetch(`${url}/api/certifications`, { headers: { cookie: firstCookie } });
    expect((await firstCatalog.json()).certifications).toEqual([{ ...firstCertification, saved: true }]);
  });
});

describe('POST /api/certifications/validate', () => {
  async function signIn(url: string) {
    const registration = await postJson(`${url}/api/auth/register`, {
      name: 'Jordan',
      email: 'jordan@example.com',
      password: 'a-secure-password',
    });
    return registration.headers.get('set-cookie')!;
  }

  function postValidate(url: string, body: unknown, cookie?: string) {
    return fetch(`${url}/api/certifications/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  }

  it('requires a signed-in user and never calls a provider without one', async () => {
    const provider = stubProvider('github-copilot', {});
    const url = await start({ providers: [provider] });

    const res = await postValidate(url, validValidationRequest());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Sign in to check certifications.' });
    expect(provider.validationCalls).toHaveLength(0);
  });

  it('returns the validation result from the primary provider', async () => {
    const provider = stubProvider('github-copilot', {});
    const url = await start({ providers: [provider, stubProvider('gemini', {})] });

    const res = await postValidate(url, validValidationRequest(), await signIn(url));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ result: sampleValidation(), provider: 'github-copilot', model: 'github-copilot-test-model' });
    expect(Number.isNaN(Date.parse(body.checkedAt))).toBe(false);
    expect(provider.validationCalls).toEqual([validValidationRequest()]);
  });

  it.each([
    ['missing vendor', { title: 'Azure Fundamentals' }],
    ['blank title', { title: '   ', vendor: 'Microsoft' }],
    ['title over 200 characters', { title: 'x'.repeat(201), vendor: 'Microsoft' }],
    ['vendor over 100 characters', { title: 'Azure Fundamentals', vendor: 'x'.repeat(101) }],
  ])('returns 400 for an invalid request: %s', async (_label, body) => {
    const provider = stubProvider('github-copilot', {});
    const url = await start({ providers: [provider] });

    const res = await postValidate(url, body, await signIn(url));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Invalid certification name or provider.');
    expect(provider.validationCalls).toHaveLength(0);
  });

  it('returns 502 with every failure when all providers fail', async () => {
    const url = await start({
      providers: [
        stubProvider('github-copilot', { validationError: new Error('copilot down') }),
        stubProvider('gemini', { validationError: new Error('gemini down') }),
      ],
    });

    const res = await postValidate(url, validValidationRequest(), await signIn(url));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: 'Certification check failed on all providers.',
      category: 'api',
      message: "The AI services couldn't be reached or rejected the request.",
      failures: [
        { provider: 'github-copilot', category: 'api', reason: 'copilot down', message: UNREACHABLE },
        { provider: 'gemini', category: 'api', reason: 'gemini down', message: UNREACHABLE },
      ],
    });
  });

  it('reports a mixed failure when one provider is down and the other answer is unusable', async () => {
    const url = await start({
      providers: [
        stubProvider('github-copilot', { validationError: new Error('copilot down') }),
        stubProvider('gemini', { validation: sampleValidation({ description: 'Costs $165 to sit.' }) }),
      ],
    });

    const res = await postValidate(url, validValidationRequest(), await signIn(url));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.category).toBe('mixed');
    expect(body.failures.map((f: { category: string }) => f.category)).toEqual(['api', 'result']);
    expect(body.failures[1].message).toMatch(/isn't allowed to invent/);
  });

  describe('/gemini (Gemini SDK first, Copilot fallback)', () => {
    const postGemini = (url: string, body: unknown, cookie?: string) =>
      fetch(`${url}/api/certifications/validate/gemini`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      });

    it('asks Gemini first, even though Copilot is first in the configured order', async () => {
      const copilot = stubProvider('github-copilot', {});
      const gemini = stubProvider('gemini', {});
      const url = await start({ providers: [copilot, gemini] });

      const res = await postGemini(url, validValidationRequest(), await signIn(url));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toMatchObject({
        result: sampleValidation(),
        webSearch: { used: false, sources: [] },
        provider: 'gemini',
        model: 'gemini-test-model',
      });
      expect(body.fallbackReason).toBeUndefined();
      expect(gemini.validationCalls).toEqual([validValidationRequest()]);
      expect(copilot.validationCalls).toHaveLength(0);
    });

    it('falls back to Copilot when Gemini fails', async () => {
      const url = await start({
        providers: [
          stubProvider('github-copilot', {}),
          stubProvider('gemini', { validationError: new Error('gemini down') }),
        ],
      });

      const res = await postGemini(url, validValidationRequest(), await signIn(url));
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.provider).toBe('github-copilot');
      expect(body.fallbackReason).toBe('gemini: gemini down');
    });

    it('lists Gemini first in the 502 failures', async () => {
      const url = await start({
        providers: [
          stubProvider('github-copilot', { validationError: new Error('copilot down') }),
          stubProvider('gemini', { validationError: new Error('gemini down') }),
        ],
      });

      const res = await postGemini(url, validValidationRequest(), await signIn(url));
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body.category).toBe('api');
      expect(body.failures.map((f: { provider: string }) => f.provider)).toEqual(['gemini', 'github-copilot']);
    });

    it('requires sign-in and a valid body, like the default route', async () => {
      const provider = stubProvider('gemini', {});
      const url = await start({ providers: [provider] });

      expect((await postGemini(url, validValidationRequest())).status).toBe(401);
      expect((await postGemini(url, { title: 'Only a title' }, await signIn(url))).status).toBe(400);
      expect(provider.validationCalls).toHaveLength(0);
    });
  });

  it('returns a generic 500 for unexpected errors', async () => {
    const url = await start({
      providers: [],
      certificationChecks: { validateCertification: () => Promise.reject(new Error('secret internal detail')) },
    });

    const res = await postValidate(url, validValidationRequest(), await signIn(url));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'Internal server error' });
    expect(text).not.toMatch(/secret internal detail/);
  });
});

describe('security headers', () => {
  it('does not send x-powered-by', async () => {
    const url = await start({ providers: [] });
    const res = await fetch(`${url}/api/health`);
    expect(res.headers.get('x-powered-by')).toBeNull();
  });
});
