import { z } from 'zod';

export const CERTIFICATION_LEVELS = ['Foundational', 'Associate', 'Professional', 'Specialty', 'Expert'] as const;

export const CertificationSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().trim().min(1).max(200),
  vendor: z.string().trim().max(100),
  level: z.enum(CERTIFICATION_LEVELS),
  shortDescription: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
  intendedFor: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
  createdAt: z.iso.datetime(),
  /** True when the user added it manually because the AI validity check failed or was inconclusive. */
  unverified: z.boolean().optional(),
  /** Response only, from `GET /api/catalog/:id`: how many users track this entry. */
  trackerCount: z.number().int().nonnegative().optional(),
});
export type Certification = z.infer<typeof CertificationSchema>;

/** Body of `POST /api/catalog`. The server generates `id` and `createdAt`; unknown keys are stripped. */
export const NewCertificationSchema = CertificationSchema.omit({ id: true, createdAt: true, trackerCount: true });
export type NewCertification = z.infer<typeof NewCertificationSchema>;

export const TRACKER_STATUSES = ['in_progress', 'passed', 'failed'] as const;
export const TrackerStatusSchema = z.enum(TRACKER_STATUSES);
export type TrackerStatus = z.infer<typeof TrackerStatusSchema>;

/** A user's personal link to a catalog entry. Mirrored by `client/.../models/tracker.ts`. */
export const TrackerSchema = z.object({
  certificationId: z.string().min(1).max(100),
  status: TrackerStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Tracker = z.infer<typeof TrackerSchema>;

/** Body of `PUT /api/trackers/:certificationId`. */
export const SetTrackerSchema = z.object({ status: TrackerStatusSchema });

/** Route param for catalog and tracker ids. */
export const CertificationIdSchema = z.string().min(1).max(100);

/** Payload the Angular client sends with each study-plan request. */
export const StudyPlanRequestSchema = z.object({
  certification: z.object({
    id: z.string().min(1).max(100),
    title: z.string().min(1).max(200),
    vendor: z.string().max(100).optional(),
    level: z.string().max(50).optional(),
    description: z.string().min(1).max(4000),
    intendedFor: z.array(z.string().max(200)).max(20),
  }),
  preferences: z.object({
    experienceLevel: z.enum(['beginner', 'intermediate', 'advanced']),
    weeks: z.number().int().min(1).max(26),
    hoursPerWeek: z.number().int().min(1).max(40),
    focusNotes: z.string().max(1000).optional(),
    learningUrl: z.string().trim().max(2048)
      .pipe(z.url({ protocol: /^https$/, hostname: z.regexes.domain, normalize: true }))
      .refine((value) => {
        const url = new URL(value);
        return !url.username && !url.password;
      }, 'Use an HTTPS URL without embedded credentials.').optional(),
  }),
});
export type StudyPlanRequest = z.infer<typeof StudyPlanRequestSchema>;

/**
 * Shape both providers must return. Kept free of numeric/length constraints so it
 * works with Gemini structured output (JSON Schema) and the Copilot SDK's response schema alike.
 */
export const StudyPlanSchema = z.object({
  summary: z.string().describe('Two or three sentences describing the overall approach.'),
  totalWeeks: z.number().describe('Number of weeks in the plan.'),
  hoursPerWeek: z.number().describe('Planned study hours per week.'),
  prerequisites: z.array(z.string()).describe('Knowledge the learner should have or review first.'),
  weeks: z
    .array(
      z.object({
        week: z.number(),
        theme: z.string(),
        objectives: z.array(z.string()),
        activities: z.array(z.string()),
        estimatedHours: z.number(),
      }),
    )
    .describe('One entry per week, in order.'),
  resources: z.array(
    z.object({
      title: z.string(),
      type: z.enum(['official-docs', 'course', 'book', 'practice-exam', 'hands-on-lab', 'community', 'other']),
      note: z.string(),
      resourceId: z.string().describe('Exact candidate ID, or an empty string when no candidate applies. Never a URL.'),
    }),
  ),
  examTips: z.array(z.string()),
});
export type StudyPlan = z.infer<typeof StudyPlanSchema>;
export type StudyPlanResource = Omit<StudyPlan['resources'][number], 'resourceId'> & { url?: string };

/** Payload for checking that a certification exists before it can be added to the catalog. */
export const CertificationValidationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  vendor: z.string().trim().min(1).max(100),
});
export type CertificationValidationRequest = z.infer<typeof CertificationValidationRequestSchema>;

export const VALIDATION_VERDICTS = ['valid', 'retired', 'not_found', 'uncertain'] as const;

/**
 * Shape both providers must return for a validity check. Like StudyPlanSchema it has no
 * numeric/length constraints (Gemini structured output); lengths are enforced after parsing.
 * Mirrored by hand in client/src/app/core/models/certification-validation.ts.
 */
export const CertificationValidationSchema = z.object({
  verdict: z
    .enum(VALIDATION_VERDICTS)
    .describe('valid = confidently a real, currently offered credential from this issuer; retired = known to be withdrawn; not_found = not a real credential from this issuer; uncertain = not confident either way.'),
  reason: z.string().describe('One or two sentences explaining the verdict.'),
  canonicalTitle: z.string().describe('Official certification name when valid, otherwise an empty string.'),
  canonicalVendor: z.string().describe('Official issuing body name when valid, otherwise an empty string.'),
  level: z.enum(CERTIFICATION_LEVELS).describe('Closest level for the certification.'),
  shortDescription: z.string().describe('One sentence for a catalog card when valid, otherwise an empty string.'),
  description: z.string().describe('One or two paragraphs describing the skills and domains covered when valid, otherwise an empty string.'),
  intendedFor: z.array(z.string()).describe('Job roles or profiles the certification is intended for; empty when not valid.'),
  suggestions: z.array(z.string()).describe('Real certification names the user may have meant; empty when valid.'),
});
export type CertificationValidation = z.infer<typeof CertificationValidationSchema>;

export type ProviderName = 'github-copilot' | 'gemini';

/** A web page Google Search returned while grounding a check (from grounding metadata, never from model text). */
export interface ValidationSource {
  title: string;
  url: string;
}

/** How a validity check used live web search. `used` is false for providers without search (Copilot). */
export interface WebSearchInfo {
  used: boolean;
  sources: ValidationSource[];
}

/** What a provider returns for a validity check: the model's answer plus, when searched, the grounding. */
export type ProviderValidation = CertificationValidation & { webSearch?: WebSearchInfo };

export interface CertificationValidationResponse {
  result: CertificationValidation;
  webSearch: WebSearchInfo;
  provider: ProviderName;
  model: string | null;
  /** Present when the primary provider failed and the fallback answered. */
  fallbackReason?: string;
  checkedAt: string;
}

export interface StudyPlanResponse {
  plan: Omit<StudyPlan, 'resources'> & { resources: StudyPlanResource[] };
  provider: ProviderName;
  model: string | null;
  /** Present when the primary provider failed and the fallback produced the plan. */
  fallbackReason?: string;
  generatedAt: string;
}
