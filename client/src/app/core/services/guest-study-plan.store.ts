import { Injectable } from '@angular/core';
import { StudyPlanResponse } from '../models/study-plan';

export const GUEST_STUDY_PLANS_STORAGE_KEY = 'cs.guest-study-plans.v1';

@Injectable({ providedIn: 'root' })
export class GuestStudyPlanStore {
  /**
   * Loads the latest locally saved plan for a guest certification.
   */
  load(certificationId: string): StudyPlanResponse | null {
    const plans = this.loadAll();
    return plans[certificationId] ?? null;
  }

  /**
   * Saves or replaces the latest guest plan for a certification.
   */
  save(certificationId: string, response: StudyPlanResponse): void {
    const plans = this.loadAll();

    try {
      plans[certificationId] = response;
      localStorage.setItem(
        GUEST_STUDY_PLANS_STORAGE_KEY,
        JSON.stringify(plans),
      );
    } catch (error) {
      console.error('[guest-study-plan] Could not save plan locally.', error);
      throw new Error(
        'The guest study plan could not be saved in this browser.',
      );
    }
  }

  /**
   * Reads all guest plans from browser storage.
   */
  private loadAll(): Record<string, StudyPlanResponse> {
    try {
      const raw = localStorage.getItem(GUEST_STUDY_PLANS_STORAGE_KEY);
      if (!raw) return {};

      const parsed: unknown = JSON.parse(raw);

      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        throw new Error('Guest study plans have an invalid format.');
      }

      return parsed as Record<string, StudyPlanResponse>;
    } catch (error) {
      console.error('[guest-study-plan] Could not load local plans.', error);
      return {};
    }
  }
}