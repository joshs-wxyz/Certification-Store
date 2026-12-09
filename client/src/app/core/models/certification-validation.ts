// Mirrors CertificationValidationSchema in server/src/schema.ts. Keep in sync (same commit).
import { CertificationLevel } from './certification';
import { ProviderName } from './study-plan';

export type ValidationVerdict = 'valid' | 'retired' | 'not_found' | 'uncertain';

export interface CertificationValidationRequest {
  title: string;
  vendor: string;
}

export interface CertificationValidation {
  verdict: ValidationVerdict;
  reason: string;
  /** Official names; empty unless the verdict is `valid`. */
  canonicalTitle: string;
  canonicalVendor: string;
  level: CertificationLevel;
  /** AI-drafted catalog text; empty unless the verdict is `valid`. */
  shortDescription: string;
  description: string;
  intendedFor: string[];
  /** Real certifications the user may have meant; empty when `valid`. */
  suggestions: string[];
}

/** A web page Google Search returned while grounding the check (from Google's metadata, not the model). */
export interface ValidationSource {
  title: string;
  url: string;
}

/** Whether the check used live Google Search (Gemini) and the pages it found. */
export interface WebSearchInfo {
  used: boolean;
  sources: ValidationSource[];
}

export interface CertificationValidationResponse {
  result: CertificationValidation;
  webSearch: WebSearchInfo;
  provider: ProviderName;
  model: string | null;
  fallbackReason?: string;
  checkedAt: string;
}
