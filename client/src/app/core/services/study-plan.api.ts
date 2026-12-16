import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, of, throwError } from 'rxjs';
import { Certification } from '../models/certification';
import { StudyPlanPreferences, StudyPlanResponse } from '../models/study-plan';
import { toAiServiceError } from './ai-error';

/** Calls the BFF. API keys never reach the browser - the server holds them. */
@Injectable({ providedIn: 'root' })
export class StudyPlanApi {
  private readonly http = inject(HttpClient);

  generate(certification: Certification, preferences: StudyPlanPreferences): Observable<StudyPlanResponse> {
    const body = {
      certification: {
        id: certification.id,
        title: certification.title,
        vendor: certification.vendor || undefined,
        level: certification.level,
        description: certification.description,
        intendedFor: certification.intendedFor,
      },
      preferences: {
        ...preferences,
        focusNotes: preferences.focusNotes?.trim() || undefined,
      },
    };

    return this.http.post<StudyPlanResponse>('/api/study-plan', body).pipe(
      catchError((err: HttpErrorResponse) =>
        throwError(() =>
          toAiServiceError(err, { badRequest: 'The request was rejected as invalid. Check the form values and try again.' }),
        ),
      ),
    );
  }

  /**
   * Loads the logged-in user's latest saved plan for a certification.
   * A 404 means no server-side plan exists yet.
   */
  load(certificationId: string): Observable<StudyPlanResponse | null> {
    return this.http
      .get<StudyPlanResponse>(
        `/api/study-plans/${encodeURIComponent(certificationId)}`,
      )
      .pipe(
        catchError((err: HttpErrorResponse) => {
          if (err.status === 404) {
            return of(null);
          }

          return throwError(() =>
            toAiServiceError(err, {
              badRequest: 'The saved study plan could not be loaded.',
            }),
          );
        }),
      );
  }
}
