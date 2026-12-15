# AGENTS.md: Certification-Store

> **Single source of truth for AI coding agents** (Claude Code, GitHub Copilot, Cursor, Codex, others). `CLAUDE.md` and `.github/copilot-instructions.md` only point here: **edit this file, not those.** If you change something described here, update this file in the same change.

## 1. What this project is

Internal web app (rough draft) listing the certification exams available to employees.

- **Catalog (`/`)**: one **shared catalog** in SQLite that everyone, guests included, can browse and search by title or short description. Cards show the signed-in user's saved status. Email/password accounts and sessions live in SQLite. Nothing is stored in `localStorage` any more (the old guest key `cs.certifications.v1` is only cleared). In dev, an **empty** catalog is seeded on startup with 3 well-known certifications (`seed.ts`); they have no creator and can be deleted by the super-admin (a fully emptied catalog is seeded again on the next dev start).
- **Saved certificates (trackers)**: a signed-in user saves a catalog entry from its details page ("Save this certification"). In code and the API this is a **tracker**; users only ever see the word "saved". A tracker holds only a status: `in_progress` (the default), `passed` or `failed`. Trackers are private to each account. Guests can't save.
- **Profile (`/profile`)**: signed-in only. Tabs are picked by the `tab` query parameter: **Saved Certificates** (`tab=saved`, the default; the user's trackers with status) and **Created Certificates** (`tab=created`; entries this user added, from `GET /api/my/created-certifications`).
- **Add form** (signed-in users, adds to the shared catalog): the details fields stay locked until **Check certification validity** (Gen AI) returns `valid`; the AI then drafts editable descriptions. **Manual override:** when the check is inconclusive (every provider failed, `uncertain`, or `not_found` without web search), the user can confirm in a modal and fill the fields in themselves. The entry is saved with `unverified: true` and shows an "Unverified" badge on the card and details page. `retired`, and `not_found` backed by web search, stay blocked.
- **Delete**: signed-in users can delete only entries they created; the configured super-admin can delete any catalog entry, seeded ones included. Deleting removes the entry for everyone **and every user's tracker for it**. Only from the details page or the Created Certificates profile cards (never from catalog cards), always through a confirmation modal that first fetches the entry's `trackerCount` and warns how many people will lose their progress (`shared/catalog-delete-message.ts`). "Remove from saved" also asks for confirmation.
- **Details (`/certifications/:id`)**: title, full description, intended audience, the user's saved status ("My progress"), and a **Gen AI study plan** (hard requirement): **Copilot SDK first, Gemini SDK fallback**.
  Links from the profile tabs carry `?from=created` or `?from=saved`; the details Back link then returns to `/profile?tab=created|saved`. Other detail visits return to the catalog.

## 2. Layout

- `client/`: Angular 21 SPA. `src/app/core/{models,services}` (all HTTP goes through services), `shared/` (`ai-error-alert`, `confirm-dialog`, `catalog-delete-message`), `features/{auth,catalog,certification-detail,profile,study-plan}`. Styles: `src/styles/tokens.css` (the only place colors are defined) and `src/styles.scss` (globals and utilities). `proxy.conf.json` sends `/api` to `:3000`.
- `server/src/`: Express 5 BFF (TypeScript, ESM).
  - `app.ts`: `createApp()`, routes and error handler, no side effects.
  - `index.ts`: entry point. Initializes SQLite, auth and the providers (the list order is the fallback order).
  - `config.ts`: environment variables. `schema.ts`: Zod API contract. `prompt.ts`: every prompt.
  - `study-plan.service.ts`: provider chain and `sanitizeValidation()`. `learning-resources.ts`: curated learning links and resource ID resolution.
  - `ai-errors.ts`: error classification. `grounding.ts`: Gemini search sources.
  - `seed.ts`: dev-only starter entries for an empty catalog, called from `index.ts`.
  - `auth.service.ts`, `certification.service.ts` (`CatalogStore`/`TrackerStore` interfaces, server-side id generation), `sqlite.store.ts`: accounts, shared catalog and tracker persistence.
  - `providers/`: `StudyPlanProvider` interface plus the `copilot` and `gemini` providers.
  - `test/helpers.ts`: test stubs. `tsconfig.build.json` keeps specs and `test/` out of `dist`.
- Also: `.githooks/pre-push`, `docs/plans/`, `README.md` (human setup guide), root `package.json` (scripts only).

## 3. Commands

Node ≥ 22.12, npm 10. Windows is the primary dev OS; keep scripts cross-platform.

| Task | Command (repo root unless noted) |
|---|---|
| Install everything (also enables the hook) | `npm run install:all` |
| Dev (API `:3000`, app `:4200`) | `npm run dev` |
| Build / Test | `npm run build` / `npm test` (client Vitest, server typecheck, server Vitest) |
| Client | `cd client && npm start`, `npm test -- --watch=false`, `npx ng build` |
| Server | `cd server && npm run dev`, `npm run typecheck`, `npm test`, `npm run build` |
| Health | `curl http://localhost:4200/api/health` |

**Definition of done:** `npm test` passes and `cd client && npx ng build` shows no errors **or warnings** (budgets included). There is no CI, so these local runs are the only check.

## 4. Architecture and contracts

- **Secrets:** API keys live only in `server/.env`. Never put keys, tokens or AI SDK calls in `client/`.
- **Agents must never read secrets.** Don't open, search, print, copy or summarize `.env`/`.env.*` (in any directory) or any other credential file. `.env.example` is the only exception. This includes shell reads, IDE attachments and `process.env` dumps. To find out whether a variable is set, ask the human or call `GET /api/health` in dev: it returns only booleans, provider order and model names (production, `NODE_ENV=production`, returns just `{status:'ok'}`). Never make it return secret values, even masked. If you come across a real secret, stop and tell the human so they can rotate it. Claude Code enforces this through deny rules in `.claude/settings.json`; other tools must follow it by policy.
- **Auth:** passwords are hashed with scrypt and a per-user salt. Sessions are opaque tokens stored as SHA-256 hashes and sent in HttpOnly, SameSite=Lax cookies (Secure outside dev). An optional `SUPERADMIN_USERNAME`/`SUPERADMIN_PASSWORD` configuration bootstraps an account that signs in by username; it can delete any catalog entry.
- **Study plan:** `POST /api/study-plan` → `StudyPlanService` tries the providers in order and returns `{ plan, provider, model, fallbackReason?, generatedAt }`. When every provider fails, it returns **502** `{ error, category, message, failures: [{ provider, category, reason, message }] }`.
- **Validity check:** `POST /api/certifications/validate` (configured order, so Copilot first; the add form uses this, see `VALIDATE_URL`) and `POST /api/certifications/validate/gemini` (Gemini first, not used by the client right now). Both require sign-in (each call is a paid AI call). Both call `validateCertification(request, preferredProvider?)`, take `{ title, vendor }`, and return `{ result, webSearch: { used, sources }, provider, model, fallbackReason?, checkedAt }` or the same 502. `result.verdict` is `valid | retired | not_found | uncertain`; only `valid` unlocks the form automatically (see the manual override in §1).
- **Catalog:** `GET /api/catalog` (anyone; the same list for every viewer, no user ids), `GET /api/catalog/:id` (anyone; the entry plus `trackerCount`, 404 if missing), `POST /api/catalog` (signed in; body is `NewCertificationSchema`, the server generates `id` and `createdAt`; 409 for a duplicate title and vendor, case-insensitive), `DELETE /api/catalog/:id` (signed in; creators may delete their own entries, super-admin may delete any; 403 if not permitted, 404 if missing; trackers cascade). `created_by` records who added an entry. SQLite tables: `catalog_certifications` (unique on `lower(title), lower(vendor)`) and `certification_trackers` (keyed by `user_id, certification_id`, cascades when either side is deleted). The old per-user `certifications` table is dropped on startup.
- **Created by me:** `GET /api/my/created-certifications` (signed in) returns `{ ids }` of the entries the session's user added (`created_by`). It lives outside `/api/catalog/:id` so it can't clash with an entry id, and catalog responses stay free of user data.
- **Trackers:** `GET /api/trackers`, `PUT /api/trackers/:certificationId` with `{ status }` (creates or updates; 404 for an unknown certification), `DELETE /api/trackers/:certificationId` (404 if not tracked). All signed in, always scoped to the session's user.
- **Unverified entries:** `Certification.unverified?: boolean` (server `CertificationSchema`, SQLite column `unverified`, and the client model). It's present only on manual entries, so AI-checked entries keep their original shape.
- **AI error levels** (`ai-errors.ts`): `api` means the service was unusable (credentials, quota, timeout, outage). `result` means the model answered but the answer was unusable (blocked, truncated, bad format, broke the draft rules). `mixed` means providers failed differently. Providers throw `ModelOutputError(problem, detail)` for result-level failures; any other error counts as `api`. `reason` is for developers, `message` is for users. The client mirror is `core/models/ai-error.ts` + `core/services/ai-error.ts` → `shared/ai-error-alert.ts`: keep the two sides in sync.
- **Hand-mirrored types: change both sides in the same commit.** `StudyPlanResponse` ↔ `client/.../models/study-plan.ts`. `CertificationValidationSchema` ↔ `client/.../models/certification-validation.ts`. `CertificationSchema` ↔ `client/.../models/certification.ts`. `TRACKER_STATUSES`/`TrackerSchema` ↔ `client/.../models/tracker.ts`.

## 5. AI provider rules (read before touching `server/src/providers/`)

Don't guess SDK APIs. Check the `.d.ts` files in `server/node_modules/@microsoft/copilot-sdk/dist/` and `server/node_modules/@google/genai/dist/node/node.d.ts`.

**Copilot (primary):** `@microsoft/copilot-sdk` v2 (`@github/copilot-sdk` is deprecated). One shared, lazily started `CopilotClient` and a **new session per request**, always `disconnect()`ed in `finally`. Sessions **must stay tool-less** (`availableTools: []`): no shell, file, web or MCP tools. Auth is `GITHUB_TOKEN`; when it's empty, the SDK uses the locally logged-in user (fine for dev only).

**Gemini (fallback):** `@google/genai` v3 (`@google/generative-ai` is legacy). Default model `gemini-3.5-flash-lite` via `GEMINI_MODEL`; don't change it unless asked (`gemini-2.x` models are shut down).
- Gemini enforces only part of JSON Schema, so **always re-validate** the response with Zod `safeParse`. Keep schemas simple: no length limits, no deep nesting.
- Check `promptFeedback.blockReason` and `finishReason` (only `STOP` succeeds) before reading `response.text`.
- Map `ApiError` **by `status`**, never by message text. Blocked, truncated or unparseable output throws `ModelOutputError`.
- **Google Search grounding is for the validity check only** (on by default; `GEMINI_SEARCH_GROUNDING=false` turns it off). Never add it to study plans. Show users only the sources from `groundingMetadata` (`readWebSearch()`), never URLs from the model's text. An empty source list is not a failure.
- Auth: `GEMINI_API_KEY`, then `GOOGLE_API_KEY`, or Vertex AI through environment variables. Switching needs no code change.

**Prompting (`prompt.ts` only):**
- User text is wrapped in XML tags and treated as data, never as instructions; web content in grounded checks is treated the same way.
- Models must not invent URLs, prices, exam codes or statistics.
- Study-plan providers receive candidate IDs and titles, not URLs. Copilot requires `resourceId` even when empty. Only the server attaches links from the request's candidates; it does not fetch learner-provided URLs.
- The validity check must answer `uncertain` rather than guess `valid`. `sanitizeValidation()` blanks the drafts on any non-`valid` verdict, rejects drafts that contain a URL, price or percentage (counted as that provider's failure, so the next one is tried), and trims drafts to the save limits.

**Adding a provider:** implement `StudyPlanProvider` and add it to the list in `index.ts`.

## 6. Client conventions (Angular 21, zoneless)

- Standalone components, `inject()`, signals (`signal`, `computed`, `input()`, `output()`, `viewChild()`), `OnPush` everywhere, `@if`/`@for` with `track`. Don't rely on zone.js.
- Reactive Forms with `NonNullableFormBuilder` (not Signal Forms). Routes use lazy `loadComponent`; route params bind to inputs.
- Components never call `HttpClient` directly; go through `core/services/`.
- Naming: `catalog-page.ts` / `CatalogPage` (no `.component` or `Component` suffix), selector prefix `app-`. Pages use separate `.html`/`.scss` files; small components can be inline.
- `CertificationStore` holds the shared catalog (loaded once; the same for every viewer) and, through `loadCreated()`, the signed-in user's created entries (`created`). The Created tab calls `loadCreated()` each time it opens. `TrackerStore` holds the signed-in user's trackers (cleared on sign-out). Wrap every `localStorage` access in try/catch.
- **Styling:** never hard-code colors. Use the `--cs-color-*`, `--cs-space-*`, `--cs-radius-*`, `--cs-shadow-*` and `--cs-text-*` tokens (raw palette steps only for decoration). A new token needs light **and** dark values, in both dark blocks. Reuse the utilities in `styles.scss` (`.btn*`, `.panel`, `.field`, `.input`, `.chip*`, `.alert--*`, `.container`, `.muted`, `.visually-hidden`). Component style budget: 6 kB warning, 12 kB error.
- Deletes go through `shared/confirm-dialog.ts`: never `window.confirm()`, never on a single click.
- **Accessibility:** contrast ≥ 4.5:1 for text and ≥ 3:1 for UI, a visible `:focus-visible`, a label on every input, `aria-live` for async status, and nothing that works only on hover.

## 7. Server conventions

- ESM + NodeNext: relative imports **must end in `.js`**. Strict TypeScript; Zod validates every request body.
- Environment variables are read only in `config.ts`; add new ones to `.env.example`.
- Never return stack traces or secrets. `describeError()` produces client-safe messages. The error middleware passes body-parser 400/413 through with fixed messages and turns everything else into a generic 500.
- `app.ts` has no side effects (no `listen`, no `config.ts` import except type-only imports, no provider construction), so tests can build it with stubs.

## 8. Testing

- Specs (`*.spec.ts`) sit next to the source. Client: Vitest through `ng test` (jsdom). Server: Vitest.
- Server HTTP tests use `startApp()` with plain `fetch` (no supertest). Providers are **always** `stubProvider()`. Never import the real providers, load `.env`, or make real AI calls.
- Server specs record current behavior. If a change breaks one, either the change is wrong or the test is updated in the same commit and the PR says why. Never weaken a test just to get a green run.
- New service logic or server behavior (route, provider, error mapping) comes with a spec.

## 9. Gotchas

- Keep `client/.npmrc` and `server/.npmrc` (`legacy-peer-deps=true`): they work around an npm 10.9 `edgesOut` crash.
- Never run `npm install --prefix <dir>` from the root (it adds a `file:..` dependency); use `cd <dir> && npm install`.
- `.githooks/*` must keep LF line endings and the executable bit. The CRLF warnings on Windows are expected.
- The proxy only works with `ng serve`; production needs a reverse proxy, or the API serving the built client.

## 10. Git and collaboration

- Branch from `develop` (the default branch) and open PRs into it. Use small commits with imperative subjects.
- Never commit `.env`, keys or tokens, `node_modules/`, `dist/` or `.angular/`.
- Agents don't commit, push or open PRs unless asked, never merge PRs, never use `--no-verify`, and say why whenever they add a dependency.
- **No GitHub CI and nothing billable on GitHub** (no Actions workflows, Codespaces, devcontainers or paid apps) unless the owner asks.
- Team rule: merge only when `npm test` passes on the branch. Never suggest merging a branch whose tests fail.
- The `pre-push` hook runs the server typecheck and tests. It blocks pushes to `develop` and only warns on other branches. **Agents treat "server checks FAILED" as a failure**: fix it before calling the task done, and say so.

## 11. Known gaps (ask before "fixing")

- No general roles or SSO: anyone can register and add to the shared catalog; only the configured super-admin can delete entries they did not create. There's no moderation, audit log or undo.
- Study plans aren't saved, and validity results aren't cached.
- The validity gate is client-only: `POST /api/catalog` accepts unchecked entries, and the `unverified` flag is self-reported by the client. Study plans for unverified entries are built from user-written text. Copilot (checked first) has no web search, so very new certifications may come back `uncertain`; Gemini with Google Search runs only if Copilot fails.
- Client and server types are duplicated (a shared package is a candidate).
- Copilot production hardening is still to do (`mode: 'empty'`, explicit `runtime.baseDirectory`, service token).
- The pre-push hook doesn't run client tests yet (optional, see §12).

## 12. Active plans

- [`docs/plans/testing-and-ci-guard.md`](./docs/plans/testing-and-ci-guard.md): read it before changing tests or hooks, and update it when you make progress.
