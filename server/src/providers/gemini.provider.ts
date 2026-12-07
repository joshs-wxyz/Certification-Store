import { FinishReason, GoogleGenAI, type GenerateContentResponse, type Tool } from '@google/genai';
import { z } from 'zod';
import { ModelOutputError } from '../ai-errors.js';
import { readWebSearch } from '../grounding.js';
import {
  SYSTEM_PROMPT,
  VALIDATION_SEARCH_GUIDANCE,
  VALIDATION_SYSTEM_PROMPT,
  buildUserPrompt,
  buildValidationPrompt,
} from '../prompt.js';
import {
  CertificationValidationSchema,
  StudyPlanSchema,
  type CertificationValidationRequest,
  type ProviderValidation,
  type StudyPlan,
  type StudyPlanRequest,
} from '../schema.js';
import type { StudyPlanProvider } from './study-plan-provider.js';

interface GeminiProviderOptions {
  /**
   * Gemini Developer API key. When omitted the SDK reads its own environment variables:
   * GEMINI_API_KEY / GOOGLE_API_KEY, or Vertex AI via GOOGLE_GENAI_USE_VERTEXAI=true +
   * GOOGLE_CLOUD_PROJECT + GOOGLE_CLOUD_LOCATION (Application Default Credentials).
   */
  apiKey?: string;
  model: string;
  timeoutMs: number;
  /** Timeout for certification validity checks (shorter than study plans). */
  validationTimeoutMs: number;
  /**
   * Ground certification validity checks with Google Search (GEMINI_SEARCH_GROUNDING).
   * Never used for study plans. Grounded requests may be billed separately by Google.
   */
  searchGrounding: boolean;
}


/** JSON Schema sent to Gemini for structured output, derived from the shared Zod schema. */
function toResponseJsonSchema(schema: z.ZodType) {
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema);
  return jsonSchema;
}

const STUDY_PLAN_JSON_SCHEMA = toResponseJsonSchema(StudyPlanSchema);
const VALIDATION_JSON_SCHEMA = toResponseJsonSchema(CertificationValidationSchema);

/** Fallback provider: Google Gemini via the official Google Gen AI SDK (@google/genai), using structured output. */
export class GeminiStudyPlanProvider implements StudyPlanProvider {
  readonly name = 'gemini' as const;
  readonly model: string;
  private readonly client: GoogleGenAI;
  private readonly timeoutMs: number;
  private readonly validationTimeoutMs: number;
  private readonly searchGrounding: boolean;

  constructor(options: GeminiProviderOptions) {
    this.model = options.model;
    this.timeoutMs = options.timeoutMs;
    this.validationTimeoutMs = options.validationTimeoutMs;
    this.searchGrounding = options.searchGrounding;
    this.client = new GoogleGenAI(options.apiKey ? { apiKey: options.apiKey } : {});
  }

  async generate(request: StudyPlanRequest): Promise<StudyPlan> {
    const { data } = await this.generateJson({
      systemInstruction: SYSTEM_PROMPT,
      contents: buildUserPrompt(request),
      jsonSchema: STUDY_PLAN_JSON_SCHEMA,
      schema: StudyPlanSchema,
      label: 'study plan',
      timeoutMs: this.timeoutMs,
    });
    return data;
  }

  async validateCertification(request: CertificationValidationRequest): Promise<ProviderValidation> {
    const { data, response } = await this.generateJson({
      systemInstruction: this.searchGrounding
        ? VALIDATION_SYSTEM_PROMPT + VALIDATION_SEARCH_GUIDANCE
        : VALIDATION_SYSTEM_PROMPT,
      contents: buildValidationPrompt(request),
      jsonSchema: VALIDATION_JSON_SCHEMA,
      schema: CertificationValidationSchema,
      label: 'certification validation',
      timeoutMs: this.validationTimeoutMs,
      // Google Search grounding: lets the check recognise certifications newer than the model's training data.
      tools: this.searchGrounding ? [{ googleSearch: {} }] : undefined,
    });
    if (!this.searchGrounding) return data;
    return { ...data, webSearch: readWebSearch(response) };
  }

  /** One structured-output call: checks block/finish reasons, then re-validates the JSON locally. */
  private async generateJson<T>(options: {
    systemInstruction: string;
    contents: string;
    jsonSchema: Record<string, unknown>;
    schema: z.ZodType<T>;
    label: string;
    timeoutMs: number;
    tools?: Tool[];
  }): Promise<{ data: T; response: GenerateContentResponse }> {
    const response = await this.client.models.generateContent({
      model: this.model,
      contents: options.contents,
      config: {
        systemInstruction: options.systemInstruction,
        responseMimeType: 'application/json',
        responseJsonSchema: options.jsonSchema,
        abortSignal: AbortSignal.timeout(options.timeoutMs),
        ...(options.tools ? { tools: options.tools } : {}),
      },
    });

    const blockReason = response.promptFeedback?.blockReason;
    if (blockReason) {
      throw new ModelOutputError('blocked', `Gemini blocked the prompt (${blockReason}).`);
    }

    const finishReason = response.candidates?.[0]?.finishReason;
    if (finishReason === FinishReason.MAX_TOKENS) {
      throw new ModelOutputError('truncated', 'Gemini response was truncated (MAX_TOKENS).');
    }
    if (finishReason && finishReason !== FinishReason.STOP) {
      // SAFETY, RECITATION, BLOCKLIST, PROHIBITED_CONTENT, SPII... are content filters; anything else is a bad answer.
      const problem = /SAFETY|BLOCKLIST|PROHIBITED|SPII|RECITATION/.test(finishReason) ? 'blocked' : 'format';
      throw new ModelOutputError(problem, `Gemini stopped generating (${finishReason}).`);
    }

    const text = response.text;
    if (!text) {
      throw new ModelOutputError('format', 'Gemini returned an empty response.');
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ModelOutputError('format', 'Gemini returned invalid JSON.');
    }

    // The API enforces only a subset of JSON Schema, so always validate locally.
    const parsed = options.schema.safeParse(json);
    if (!parsed.success) {
      throw new ModelOutputError('format', `Gemini returned output that did not match the ${options.label} schema.`);
    }
    return { data: parsed.data, response };
  }
}

