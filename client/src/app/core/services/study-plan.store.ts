import { Injectable } from '@angular/core';
import { StudyPlanResponse } from '../models/study-plan';

export const STUDY_PLANS_STORAGE_KEY = 'cs.study-plans.v1';

@Injectable({ providedIn: 'root' })
export class StudyPlanStore {
  /**
   * Loads the latest generated plan for one certification from browser storage.
   */
  load(certificationId: string): StudyPlanResponse | null {
    const plans = this.loadAll();
    return plans[certificationId] ?? null;
  }

  /**
   * Saves the latest generated plan for one certification.
   * A new plan replaces the previous plan for the same certification only.
   */
  save(certificationId: string, response: StudyPlanResponse): void {
    const plans = this.loadAll();

    try {
      plans[certificationId] = response;
      localStorage.setItem(STUDY_PLANS_STORAGE_KEY, JSON.stringify(plans));
    } catch (error) {
      console.error('[study-plan] Could not save generated plan.', error);
      throw new Error('The generated study plan could not be saved in this browser.');
    }
  }

  /**
   * Reads all saved plans and returns an empty collection when no plans exist.
   */
  private loadAll(): Record<string, StudyPlanResponse> {
    try {
      const raw = localStorage.getItem(STUDY_PLANS_STORAGE_KEY);
      if (!raw) return {};

      const parsed: unknown = JSON.parse(raw);
      if (!isStudyPlanRecord(parsed)) {
        throw new Error('Saved study plans have an invalid format.');
      }

      return parsed;
    } catch (error) {
      console.error('[study-plan] Could not load saved plans.', error);
      return {};
    }
  }
}

/**
 * Performs a minimal runtime validation before data from localStorage is used.
 */
function isStudyPlanRecord(value: unknown): value is Record<string, StudyPlanResponse> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  return Object.values(value).every((response) => isStudyPlanResponse(response));
}

/**
 * Validates the persisted response shape needed by the study-plan screen.
 */
function isStudyPlanResponse(value: unknown): value is StudyPlanResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const response = value as Partial<StudyPlanResponse>;

  return (
    typeof response.plan === 'object' &&
    response.plan !== null &&
    typeof response.provider === 'string' &&
    typeof response.generatedAt === 'string'
  );
}