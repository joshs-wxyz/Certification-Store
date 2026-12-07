import type {
  CertificationValidationRequest,
  ProviderName,
  ProviderValidation,
  StudyPlan,
  StudyPlanRequest,
} from '../schema.js';

/** An AI provider. Every task it supports goes through the same fallback chain (StudyPlanService). */
export interface StudyPlanProvider {
  readonly name: ProviderName;
  readonly model: string | null;
  generate(request: StudyPlanRequest): Promise<StudyPlan>;
  /** May include `webSearch` when the provider grounded the answer with live search (Gemini only). */
  validateCertification(request: CertificationValidationRequest): Promise<ProviderValidation>;
  dispose?(): Promise<void>;
}
