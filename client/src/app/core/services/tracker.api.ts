import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { Tracker, TrackerStatus } from '../models/tracker';
import { toApiError } from './http-error';

interface TrackerListResponse {
  trackers: Tracker[];
}

interface TrackerResponse {
  tracker: Tracker;
}

/** The signed-in user's personal trackers. Every call needs a session. */
@Injectable({ providedIn: 'root' })
export class TrackerApi {
  private readonly http = inject(HttpClient);

  list(): Observable<Tracker[]> {
    return this.http.get<TrackerListResponse>('/api/trackers').pipe(
      map(({ trackers }) => trackers),
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error, 'tracker service'))),
    );
  }

  /** Starts tracking, or changes the status of an existing tracker. */
  set(certificationId: string, status: TrackerStatus): Observable<Tracker> {
    return this.http.put<TrackerResponse>(`/api/trackers/${encodeURIComponent(certificationId)}`, { status }).pipe(
      map(({ tracker }) => tracker),
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error, 'tracker service'))),
    );
  }

  remove(certificationId: string): Observable<void> {
    return this.http.delete<void>(`/api/trackers/${encodeURIComponent(certificationId)}`).pipe(
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error, 'tracker service'))),
    );
  }
}
