import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { AuthService } from './auth.service.js';
import { SqliteStore } from './sqlite.store.js';
import { seedCatalog } from './seed.js';
import { createApp } from './app.js';
import { config } from './config.js';
import { CopilotStudyPlanProvider } from './providers/copilot.provider.js';
import { GeminiStudyPlanProvider } from './providers/gemini.provider.js';
import { StudyPlanService } from './study-plan.service.js';

// The order of this list is the fallback order.
const studyPlans = new StudyPlanService([
  new CopilotStudyPlanProvider({
    githubToken: config.copilot.githubToken,
    model: config.copilot.model,
    timeoutMs: config.aiTimeoutMs,
    validationTimeoutMs: config.aiValidationTimeoutMs,
  }),
  new GeminiStudyPlanProvider({
    apiKey: config.gemini.apiKey,
    model: config.gemini.model,
    timeoutMs: config.aiTimeoutMs,
    validationTimeoutMs: config.aiValidationTimeoutMs,
    searchGrounding: config.gemini.searchGrounding,
  }),
]);

const dataDirectory = fileURLToPath(new URL('../data/', import.meta.url));
mkdirSync(dataDirectory, { recursive: true });
const database = new SqliteStore(join(dataDirectory, 'users.sqlite'));
// Fresh local starts get a few well-known certifications to browse. Never in production.
if (config.isDev) {
  const seeded = seedCatalog(database);
  if (seeded > 0) console.log(`[server] Seeded the empty catalog with ${seeded} certifications`);
}
const auth = new AuthService(database);
if (config.superAdmin.password) {
  await auth.ensureSuperAdmin(config.superAdmin.username, config.superAdmin.password);
}
const app = createApp({ studyPlans, studyPlanStore: database, certificationChecks: studyPlans, auth, catalog: database, trackers: database, config });

const server = app.listen(config.port, () => {
  console.log(`[server] Certification-Store API listening on http://localhost:${config.port}`);
});

async function shutdown(signal: string) {
  console.log(`[server] ${signal} received, shutting down`);
  server.close();
  await studyPlans.dispose();
  database.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
