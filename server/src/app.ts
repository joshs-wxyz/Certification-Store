import { STATUS_CODES } from 'node:http';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { config as appConfig } from './config.js';
import {
  AuthService,
  EmailAlreadyRegisteredError,
  InvalidCredentialsError,
  LoginSchema,
  RegisterSchema,
  type AuthUser,
} from './auth.service.js';
import {
  CertificationIdSchema,
  CertificationValidationRequestSchema,
  NewCertificationSchema,
  SetTrackerSchema,
  StudyPlanRequestSchema,
  type ProviderName,
} from './schema.js';
import { AllProvidersFailedError, type StudyPlanService } from './study-plan.service.js';
import {
  createCatalogEntry,
  DuplicateCertificationError,
  type CatalogStore,
  type TrackerStore,
  type StudyPlanStore,
} from './certification.service.js';

/** The config fields the app needs. Type-only import, so tests never load `.env`. */
export type AppConfig = Pick<typeof appConfig, 'isDev' | 'copilot' | 'gemini' | 'superAdmin'>;

export interface AppOptions {
  studyPlans: Pick<StudyPlanService, 'generate'>;
  studyPlanStore: StudyPlanStore;
  /** AI validity check that gates adding a certification. Usually the same StudyPlanService instance. */
  certificationChecks: Pick<StudyPlanService, 'validateCertification'>;
  auth: AuthService;
  /** Shared catalog. Usually the same SqliteStore instance as `trackers`. */
  catalog: CatalogStore;
  /** Per-user trackers (status per catalog entry). */
  trackers: TrackerStore;
  config: AppConfig;
  /** Environment used for credential checks in the health diagnostics. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
}

/** Health diagnostics: booleans, provider order and model names only. Never return credential values here. */
export function buildHealthDiagnostics(config: AppConfig, env: NodeJS.ProcessEnv = process.env) {
  return {
    'github-copilot': {
      order: 1,
      tokenConfigured: Boolean(config.copilot.githubToken),
      model: config.copilot.model ?? 'runtime default',
    },
    gemini: {
      order: 2,
      apiKeyConfigured: Boolean(config.gemini.apiKey || env['GOOGLE_API_KEY']),
      vertexAi: config.gemini.usesVertexAi,
      model: config.gemini.model,
      searchGroundingForChecks: config.gemini.searchGrounding,
    },
  };
}

/** Client-safe messages for 4xx errors raised by the body parser (malformed JSON, body too large, ...). */
const CLIENT_ERROR_MESSAGES: Record<number, string> = {
  400: 'Malformed request body.',
  413: 'Request body too large (limit 32 kB).',
};

function clientErrorStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const status = (err as { status?: unknown; statusCode?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

/** Builds the Express app without starting it, so tests can run it with stub providers. */
export function createApp({
  studyPlans,
  studyPlanStore,
  certificationChecks,
  auth,
  catalog,
  trackers,
  config,
  env = process.env,
}: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  const isSuperAdmin = (user: AuthUser) =>
    user.username?.toLowerCase() === config.superAdmin.username.toLowerCase();
  const responseUser = (user: AuthUser) => ({ ...user, isSuperAdmin: isSuperAdmin(user) });

  app.get('/api/health', (_req, res) => {
    // Provider/credential diagnostics (booleans only, never values) are dev-only.
    if (!config.isDev) {
      res.json({ status: 'ok' });
      return;
    }
    res.json({ status: 'ok', providers: buildHealthDiagnostics(config, env) });
  });

  app.post('/api/auth/register', async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid registration details.', issues: parsed.error.issues });
      return;
    }

    try {
      const result = await auth.register(parsed.data);
      setSessionCookie(res, result.token, config.isDev);
      res.status(201).json({ user: responseUser(result.user) });
    } catch (error) {
      if (error instanceof EmailAlreadyRegisteredError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email or password.', issues: parsed.error.issues });
      return;
    }

    try {
      const result = await auth.login(parsed.data);
      setSessionCookie(res, result.token, config.isDev);
      res.json({ user: responseUser(result.user) });
    } catch (error) {
      if (error instanceof InvalidCredentialsError) {
        res.status(401).json({ error: error.message });
        return;
      }
      throw error;
    }
  });

  app.get('/api/auth/me', (req, res) => {
    const user = auth.currentUser(readSessionToken(req.headers.cookie));
    if (!user) {
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    res.json({ user: responseUser(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    auth.logout(readSessionToken(req.headers.cookie));
    res.setHeader('Set-Cookie', clearSessionCookie(config.isDev));
    res.status(204).end();
  });

  /** Resolves the signed-in user from the session cookie, or answers 401 and returns undefined. */
  const requireUser = (req: Request, res: Response, message: string): AuthUser | undefined => {
    const user = auth.currentUser(readSessionToken(req.headers.cookie));
    if (!user) res.status(401).json({ error: message });
    return user ?? undefined;
  };

  // ---------- Shared catalog: anyone can browse, signed-in users add, creators/admins delete ----------

  app.get('/api/catalog', (_req, res) => {
    res.json({ certifications: catalog.listCatalog() });
  });

  /** One entry with `trackerCount`, so the delete dialog can say how many people lose their progress. */
  app.get('/api/catalog/:id', (req, res) => {
    const id = CertificationIdSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid certification id.' });
      return;
    }
    const certification = catalog.findCatalogEntry(id.data);
    if (!certification) {
      res.status(404).json({ error: 'Certification not found.' });
      return;
    }
    res.json({ certification });
  });

  app.post('/api/catalog', (req, res) => {
    const user = requireUser(req, res, 'Sign in to add certifications to the catalog.');
    if (!user) return;

    const parsed = NewCertificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid certification.', issues: parsed.error.issues });
      return;
    }

    const certification = createCatalogEntry(parsed.data);
    try {
      catalog.addToCatalog(user.id, certification);
    } catch (error) {
      if (error instanceof DuplicateCertificationError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
    res.status(201).json({ certification });
  });

  app.delete('/api/catalog/:id', (req, res) => {
    const user = requireUser(req, res, 'Sign in to remove certifications from the catalog.');
    if (!user) return;

    const id = CertificationIdSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid certification id.' });
      return;
    }

    if (!isSuperAdmin(user) && !catalog.isCreatedBy(user.id, id.data)) {
      if (!catalog.findCatalogEntry(id.data)) {
        res.status(404).json({ error: 'Certification not found.' });
        return;
      }
      res.status(403).json({ error: 'You can only remove certifications you created.' });
      return;
    }

    if (catalog.deleteFromCatalog(id.data) === 'not_found') {
      res.status(404).json({ error: 'Certification not found.' });
      return;
    }
    res.status(204).end();
  });

  /**
   * Ids of the catalog entries the signed-in user added (the profile's Created tab). Kept off
   * `/api/catalog/:id` so it can't clash with an entry id, and so catalog responses carry no user data.
   */
  app.get('/api/my/created-certifications', (req, res) => {
    const user = requireUser(req, res, 'Sign in to see the certifications you added.');
    if (!user) return;
    res.json({ ids: catalog.listCreatedIds(user.id) });
  });

  // ---------- Personal trackers: signed-in users only, scoped to their account ----------

  app.get('/api/trackers', (req, res) => {
    const user = requireUser(req, res, 'Sign in to see your tracked certifications.');
    if (!user) return;
    res.json({ trackers: trackers.listTrackers(user.id) });
  });

  app.put('/api/trackers/:certificationId', (req, res) => {
    const user = requireUser(req, res, 'Sign in to track certifications.');
    if (!user) return;

    const id = CertificationIdSchema.safeParse(req.params.certificationId);
    const body = SetTrackerSchema.safeParse(req.body);
    if (!id.success || !body.success) {
      res.status(400).json({ error: 'Invalid tracker update.', issues: body.success ? [] : body.error.issues });
      return;
    }
    if (!catalog.hasCatalogEntry(id.data)) {
      res.status(404).json({ error: 'Certification not found.' });
      return;
    }

    res.json({ tracker: trackers.setTracker(user.id, id.data, body.data.status) });
  });

  app.delete('/api/trackers/:certificationId', (req, res) => {
    const user = requireUser(req, res, 'Sign in to stop tracking certifications.');
    if (!user) return;

    const id = CertificationIdSchema.safeParse(req.params.certificationId);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid certification id.' });
      return;
    }
    if (!trackers.removeTracker(user.id, id.data)) {
      res.status(404).json({ error: 'You aren’t tracking this certification.' });
      return;
    }
    res.status(204).end();
  });

  /** Certification validity check. `preferredProvider` goes first; the others are the fallback. */
  const validateCertification = (preferredProvider?: ProviderName) => async (req: Request, res: Response) => {
    // Signed-in only: every check is a paid AI call.
    const user = auth.currentUser(readSessionToken(req.headers.cookie));
    if (!user) {
      res.status(401).json({ error: 'Sign in to check certifications.' });
      return;
    }

    const parsed = CertificationValidationRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid certification name or provider.', issues: parsed.error.issues });
      return;
    }

    try {
      res.json(await certificationChecks.validateCertification(parsed.data, preferredProvider));
    } catch (err) {
      if (err instanceof AllProvidersFailedError) {
        res.status(502).json(err.toResponseBody('Certification check failed on all providers.'));
        return;
      }
      throw err;
    }
  };

  // Configured order: Copilot first, Gemini fallback.
  app.post('/api/certifications/validate', validateCertification());
  // Gemini SDK first, Copilot fallback. Not used by the client right now.
  app.post('/api/certifications/validate/gemini', validateCertification('gemini'));

  app.get('/api/study-plans/:certificationId', (req, res) => {
    const user = auth.currentUser(readSessionToken(req.headers.cookie));

    if (!user) {
      res.status(401).json({ error: 'Sign in to load saved study plans.' });
      return;
    }

    const parsedId = CertificationIdSchema.safeParse(req.params.certificationId);

    if (!parsedId.success) {
      res.status(400).json({ error: 'Invalid certification id.' });
      return;
    }

    const response = studyPlanStore.findStudyPlan(user.id, parsedId.data);

    if (!response) {
      res.status(404).json({ error: 'No saved study plan found.' });
      return;
    }

    res.json(response);
  });

  app.post('/api/study-plan', async (req, res) => {
    const parsed = StudyPlanRequestSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid request',
        issues: parsed.error.issues,
      });
      return;
    }

    try {
      const response = await studyPlans.generate(parsed.data);
      const user = auth.currentUser(readSessionToken(req.headers.cookie));

      if (user) {
        studyPlanStore.saveStudyPlan(
          user.id,
          parsed.data.certification.id,
          response,
        );
      }

      res.json(response);
    } catch (err) {
      if (err instanceof AllProvidersFailedError) {
        res.status(502).json(
          err.toResponseBody('Study plan generation failed on all providers.'),
        );
        return;
      }

      throw err;
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = clientErrorStatus(err);
    if (status !== undefined) {
      res.status(status).json({ error: CLIENT_ERROR_MESSAGES[status] ?? STATUS_CODES[status] ?? 'Bad request' });
      return;
    }
    console.error('[server] Unhandled error', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

function readSessionToken(cookieHeader: string | undefined): string | undefined {
  const prefix = `${AuthService.sessionCookieName}=`;
  const cookie = cookieHeader?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix));
  const token = cookie?.slice(prefix.length);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined;
}

function setSessionCookie(res: Response, token: string, isDev: boolean): void {
  const secure = isDev ? '' : '; Secure';
  res.setHeader(
    'Set-Cookie',
    `${AuthService.sessionCookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${AuthService.sessionMaxAgeSeconds}${secure}`,
  );
}

function clearSessionCookie(isDev: boolean): string {
  const secure = isDev ? '' : '; Secure';
  return `${AuthService.sessionCookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}
