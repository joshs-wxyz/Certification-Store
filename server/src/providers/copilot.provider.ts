import { CopilotClient, type CopilotSession } from '@microsoft/copilot-sdk';
import { toCopilotResultError } from '../ai-errors.js';
import { SYSTEM_PROMPT, VALIDATION_SYSTEM_PROMPT, buildUserPrompt, buildValidationPrompt } from '../prompt.js';
import {
  CertificationValidationSchema,
  StudyPlanSchema,
  type CertificationValidation,
  type CertificationValidationRequest,
  type StudyPlan,
  type StudyPlanRequest,
} from '../schema.js';
import type { StudyPlanProvider } from './study-plan-provider.js';

interface CopilotProviderOptions {
  /** GitHub token with Copilot access. When omitted the SDK uses the locally logged-in user. */
  githubToken?: string;
  /** Copilot model id; undefined = runtime default. */
  model?: string;
  timeoutMs: number;
  /** Timeout for certification validity checks (shorter than study plans). */
  validationTimeoutMs: number;
}

/**
 * Primary provider: GitHub Copilot via the Copilot SDK.
 * The SDK drives the Copilot runtime over JSON-RPC, so this must run server-side (Node only).
 */
export class CopilotStudyPlanProvider implements StudyPlanProvider {
  readonly name = 'github-copilot' as const;
  readonly model: string | null;
  private clientPromise?: Promise<CopilotClient>;

  constructor(private readonly options: CopilotProviderOptions) {
    this.model = options.model ?? null;
  }

  /** Lazily start one shared client; reset on failure so the next request can retry. */
  private getClient(): Promise<CopilotClient> {
    if (!this.clientPromise) {
      const client = new CopilotClient({
        mode: 'coding-agent',
        github: this.options.githubToken ? { token: this.options.githubToken } : undefined,
      });
      this.clientPromise = client
        .start()
        .then(() => client)
        .catch((err: unknown) => {
          this.clientPromise = undefined;
          throw err;
        });
    }
    return this.clientPromise;
  }

  async generate(request: StudyPlanRequest): Promise<StudyPlan> {
    // sendAndWait with a Zod response schema returns the parsed, validated object.
    return this.withSession(SYSTEM_PROMPT, (session) =>
      session.sendAndWait({ prompt: buildUserPrompt(request) }, StudyPlanSchema, this.options.timeoutMs),
    );
  }

  async validateCertification(request: CertificationValidationRequest): Promise<CertificationValidation> {
    return this.withSession(VALIDATION_SYSTEM_PROMPT, (session) =>
      session.sendAndWait(
        { prompt: buildValidationPrompt(request) },
        CertificationValidationSchema,
        this.options.validationTimeoutMs,
      ),
    );
  }

  /** Runs one request in a fresh, tool-less session and always disconnects it. */
  private async withSession<T>(systemPrompt: string, send: (session: CopilotSession) => Promise<T>): Promise<T> {
    const client = await this.getClient();
    const session = await client.createSession({
      clientName: 'certification-store',
      model: this.options.model,
      systemMessage: { mode: 'replace', content: systemPrompt },
      // Pure text generation: expose no tools (no shell, file or web access).
      tools: { availableTools: [] },
    });

    try {
      return await send(session);
    } catch (err) {
      // The SDK throws plain errors for unusable answers; tag those as result-level failures.
      throw toCopilotResultError(err);
    } finally {
      await session.disconnect().catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    const client = await this.clientPromise?.catch(() => undefined);
    await client?.stop();
  }
}
