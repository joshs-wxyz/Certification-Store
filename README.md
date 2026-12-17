# Certification-Store (rough draft)

An internal Angular 21 app that lists the certification exams currently available to employees and generates a personalised Gen AI study plan for each one.

```
Certification-Store/
├── client/   Angular 21 SPA (standalone components, signals, zoneless, Vitest)
├── server/   Node/Express 5 BFF: holds the API keys and runs the Gen AI providers
└── package.json   root scripts (runs both together with `concurrently`)
```

> **Working with AI coding tools?** [`AGENTS.md`](./AGENTS.md) is the single source of truth for agent context. `CLAUDE.md` (Claude Code) and `.github/copilot-instructions.md` (GitHub Copilot) both point to it. Update `AGENTS.md` only.

## Features

| Area                       | What it does                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Catalog (landing page)** | One shared catalog for everyone, stored in SQLite. Guests can browse it. In development an empty catalog is seeded with 3 well-known certifications. |
| **Search**                 | Filters the catalog by certification title or short description.                                                                                                         |
| **Add / delete**           | Signed-in users add to the shared catalog with "+ Add to the shared catalog" (an inline form). Duplicates (same title and provider) are refused. Users can delete only entries they created; the super-admin can delete any entry. That removes it for everyone, including everyone's saved status for it; the confirmation says how many people saved it. |
| **Saved certificates**     | On a details page, signed-in users choose **Save this certification**, then set their status: In progress, Passed or Failed. Saved certificates are private to each account. |
| **Profile**                | `/profile` has two tabs: **Saved Certificates** (with your status) and **Created Certificates** (the entries you added). Opening a certification from a tab and pressing Back returns to that tab. |
| **Validity check (Gen AI)** | In the add form, enter the certification name and provider, then click **Check certification validity**. The other fields stay locked until the AI confirms the certification is real and current. Copilot checks it first. If Copilot fails, Gemini checks it with Google Search and lists the sources it found. It then fills in the official name and draft descriptions for you to review. If the AI can't settle the question (all providers failed, it's unsure, or it found nothing without web search), you can choose **Enter details manually**; the entry is marked **Unverified**. |
| **Details page**           | `/certifications/:id` shows the title, description, intended audience, saved status, and official registration links for verified exams from supported issuers (AWS, Microsoft, and Google Cloud). |
| **Accounts**              | Sign in or create an email/password account from the header. A configurable bootstrap account can also sign in by username. User records and hashed passwords are stored in SQLite on the server. |
| **Study plan (Gen AI)**    | You enter your experience level, weeks, hours per week, and optional notes. The plan includes exam tips and clickable learning links for supported vendors. For other vendors, optionally add a public HTTPS learning resource in the study-plan form. |
| **Theme**                  | Purple-centric design tokens with light and dark modes (System → Light → Dark toggle in the header).                                                                     |

## Architecture

```
Browser (Angular) ──POST /api/study-plan──▶ Express BFF ──▶ 1) GitHub Copilot SDK  (@microsoft/copilot-sdk)
        ▲                                         │        2) Google Gemini SDK  (@google/genai) ← fallback
        └──────────── StudyPlanResponse ◀─────────┘

Browser (Angular) ──POST /api/auth/{register,login}──▶ Express BFF ──▶ SQLite (users and sessions)
        ▲                           HttpOnly session cookie ◀───────────┘

Shared catalog ──▶ GET /api/catalog (anyone), POST/DELETE (signed in) ──▶ SQLite catalog_certifications
Saved certificates ──▶ /api/trackers (signed in) ──▶ SQLite certification_trackers scoped to user id
Created certificates ──▶ GET /api/my/created-certifications (signed in) ──▶ ids where created_by = user id

Add form ──POST /api/certifications/validate (signed in)──▶ 1) Copilot SDK  2) Gemini ← fallback ──▶ verdict + drafts
```

- **API keys stay on the server.** They are read from `server/.env` and never sent to the browser. In development the Angular dev server proxies `/api` to `http://localhost:3000` (`client/proxy.conf.json`).
- **Account data stays on the server.** SQLite stores user profiles, scrypt password hashes, and hashed session tokens in `server/data/users.sqlite`. Sessions are issued as HttpOnly, SameSite=Lax cookies and use the Secure flag outside development.
- **One shared catalog, private saved certificates.** Every visitor sees the same catalog. A saved certificate (a "tracker" in the code and API) links one account to one catalog entry and holds that user's status; other users never see it. The server generates catalog ids and timestamps.
- **Provider chain:** `StudyPlanService` tries Copilot first. If Copilot throws for any reason (auth, timeout, invalid output), the service logs the reason and retries with Gemini. The response says which provider produced the plan, and the UI shows a notice when the fallback was used. If both fail, the server returns `502` with the reason from each provider. Each failure is labelled as **API level**, meaning the service couldn't be used (credentials, quota, timeout, outage), or **result level**, meaning the model answered but the answer was unusable (blocked, cut off, wrong format, or invented details). Each failure also comes with a plain-language message. The UI shows the label and message for every provider.
- **The same schema for both providers:** one Zod schema (`server/src/schema.ts`) validates the output of both.
  - Copilot: `session.sendAndWait({ prompt }, StudyPlanSchema, timeout)` returns a parsed, typed object. The session runs with **no tools** enabled (`tools.availableTools: []`), so it is pure text generation with no shell, file, or web access.
  - Gemini: `ai.models.generateContent()` with `responseMimeType: 'application/json'` and a `responseJsonSchema` generated from the same Zod schema (`z.toJSONSchema`). Gemini enforces only a subset of JSON Schema, so the result is always re-validated with Zod. The default model is `gemini-3.5-flash-lite`. Responses that were blocked or cut short (`blockReason`, or a `finishReason` other than `STOP`) count as failures.
- **Prompt-injection hygiene:** certification text and the learner's notes are wrapped in XML tags. The system prompt tells the model to treat them as data. The request body is validated with Zod and size-limited (32 kB).

## Getting started

Requirements: Node `>= 22.12` (Node 22.23 tested). The Copilot runtime ships as a platform package (`@microsoft/copilot-sdk-win32-x64` was installed automatically).

```powershell
cd Certification-Store
npm run install:all                     # root + server + client
Copy-Item server/.env.example server/.env   # then fill in the keys
npm run dev                             # API on :3000, app on http://localhost:4200
```

### `server/.env`

| Variable                                                                     | Purpose                                                                                                                                                                    |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GITHUB_TOKEN`                                                               | GitHub token for an account or org with a Copilot license. **If empty, the SDK uses the locally logged-in GitHub/Copilot CLI user**, which is handy for local development. |
| `COPILOT_MODEL`                                                              | Optional Copilot model id. If empty, the Copilot runtime's default model is used.                                                                                          |
| `GEMINI_API_KEY`                                                             | Gemini Developer API key (from Google AI Studio) for the fallback.                                                                                                         |
| `GEMINI_MODEL`                                                               | Defaults to `gemini-3.5-flash-lite`.                                                                                                                                       |
| `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION` | Optional: use Vertex AI (Application Default Credentials) instead of an API key. Leave `GEMINI_API_KEY` empty.                                                             |
| `AI_TIMEOUT_MS`                                                              | Timeout per provider (default `120000`).                                                                                                                                   |
| `GEMINI_SEARCH_GROUNDING`                                                    | Google Search grounding for the Gemini certification validity check (default on; set `false` to disable). Grounded requests may be billed separately by Google.          |
| `AI_VALIDATION_TIMEOUT_MS`                                                   | Timeout per provider for the certification validity check (default `30000`).                                                                                              |
| `SUPERADMIN_USERNAME`                                                        | Optional bootstrap account username (default `superadmin`).                                                                                                                |
| `SUPERADMIN_PASSWORD`                                                        | Optional bootstrap account password. When set, the account is created or its password updated at server startup. Leave blank to skip bootstrap provisioning.                 |

`GET /api/health` reports which credentials are configured. It never returns their values.

Set `SUPERADMIN_PASSWORD` in the uncommitted `server/.env` file to provision the super-admin account. It can delete any catalog entry; regular users can delete only entries they created. An empty password skips provisioning and password updates; it does not delete an account previously created in SQLite. Since regular accounts require an email, the bootstrap account receives an internal `<username>@local.invalid` address and signs in with its username.

## Scripts

| Where  | Command                 | What                                                                                    |
| ------ | ----------------------- | --------------------------------------------------------------------------------------- |
| root   | `npm run dev`           | server (tsx watch) and client (`ng serve`) together                                     |
| root   | `npm run build`         | `tsc` for the server and `ng build` for the client                                      |
| root   | `npm test`              | client unit tests (Vitest), server typecheck, server tests (Vitest)                     |
| root   | `npm run hooks:install` | enables the pre-push hook (already part of `install:all`)                               |
| client | `npm test`              | Vitest via `ng test`                                                                    |
| server | `npm test`              | Vitest: API and provider-chain behavior with stubbed AI providers (no keys, no network) |

## Contributing

- Branch from `develop` and open pull requests into `develop`.
- There is no GitHub CI: tests run locally only, so nothing uses GitHub Actions minutes. **Don't merge a PR unless `npm test` passes locally on its branch.**
- The pre-push hook runs the server typecheck and tests before you push. On a feature branch a failure only prints a warning, so you can still push work in progress. A push straight to `develop` is blocked until the checks pass. Don't get around it with `--no-verify`.
- If a change is meant to alter API behavior, update the matching test in the same PR and say so in the description.

## Notes and known gaps (draft scope)

- **Copilot SDK package:** `@github/copilot-sdk` is deprecated on npm in favor of **`@microsoft/copilot-sdk` v2**, so this draft uses v2.
- **npm quirk:** in `client/`, npm 10.9 crashes on a peer-dependency bug (`Cannot read properties of null (reading 'edgesOut')`). `client/.npmrc` sets `legacy-peer-deps=true` to work around it.
- **The validity check is enforced only in the browser.** `POST /api/catalog` does not check for a validation, so a direct API call can still save an unchecked entry. Copilot checks first and uses only what its model already knows, with no web search, so a very new certification can come back as `uncertain`. Gemini, with Google Search, runs only if Copilot fails. The user can then add it manually, and it's marked **Unverified**.
- **Limited admin controls.** Anyone can register and add to the shared catalog. Regular users can delete only their own entries; the configured super-admin can delete any entry. There is no moderation workflow, audit log or undo.
- **Copilot server-mode hardening:** the draft uses client `mode: "coding-agent"` with tools disabled. For a multi-user deployment, consider `mode: "empty"` with an explicit `runtime.baseDirectory` and a dedicated service token.
- **Study plans aren't saved.** Regenerating replaces the plan in view. Caching or saving plans per user would need a backend store.
- The client and server models are duplicated (`client/src/app/core/models/study-plan.ts` and `server/src/schema.ts`). A shared package could remove the duplication later.

## Design tokens

`client/src/styles/tokens.css` came from a color-theory research pass. It uses a triadic-leaning scheme: a violet primary (OKLCH hue 300), a deep-teal accent (hue 195), purple-tinted neutrals, and status colors tuned to sit next to purple. Every text pair was computed at ≥ 4.5:1 contrast and every UI pair at ≥ 3:1 (WCAG 2.2) in both light and dark themes. All tokens use the `--cs-` prefix.
?
