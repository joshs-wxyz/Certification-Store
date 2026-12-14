import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { Certification, NewCertification } from '../models/certification';
import { toApiError } from './http-error';

interface CertificationListResponse {
  certifications: Certification[];
}

interface CertificationResponse {
  certification: Certification;
}

/** The shared catalog. Anyone can read it; adding and deleting need a signed-in session. */
@Injectable({ providedIn: 'root' })
export class CertificationApi {
  private readonly http = inject(HttpClient);

  list(): Observable<Certification[]> {
    return this.http.get<CertificationListResponse>('/api/catalog').pipe(
      map(({ certifications }) => certifications),
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error))),
    );
  }

  /** One entry with a fresh `trackerCount`. */
  get(id: string): Observable<Certification> {
    return this.http.get<CertificationResponse>(`/api/catalog/${encodeURIComponent(id)}`).pipe(
      map(({ certification }) => certification),
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error))),
    );
  }

  add(certification: NewCertification): Observable<Certification> {
    return this.http.post<CertificationResponse>('/api/catalog', certification).pipe(
      map(({ certification: saved }) => saved),
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error))),
    );
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/catalog/${encodeURIComponent(id)}`).pipe(
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error))),
    );
  }

  /** Ids of the entries the signed-in user added (the profile's Created tab). */
  listCreatedIds(): Observable<string[]> {
    return this.http.get<{ ids: string[] }>('/api/my/created-certifications').pipe(
      map(({ ids }) => ids),
      catchError((error: HttpErrorResponse) => throwError(() => toApiError(error))),
    );
  }
}
