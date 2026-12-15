import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Certification } from '../../../core/models/certification';
import { AuthApi } from '../../../core/services/auth.api';
import { CertificationStore } from '../../../core/services/certification.store';
import { SavedCertificates } from './saved-certificates';

describe('SavedCertificates', () => {
  it('loads account bookmarks and removes unsaved entries from the tab without deleting certifications', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SavedCertificates],
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        {
          provide: AuthApi,
          useValue: {
            sessionReady: signal(true),
            currentUser: signal({ id: 1, name: 'Test', email: 'test@example.com' }),
          },
        },
      ],
    });
    const certification: Certification = {
      id: 'saved-cert', title: 'Bookmarked certification', vendor: 'Example', level: 'Associate',
      shortDescription: 'Short description.', description: 'Full description.',
      intendedFor: ['Engineers'], createdAt: '2026-12-14T00:00:00.000Z', saved: true,
    };
    const fixture = TestBed.createComponent(SavedCertificates);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/certifications').flush({
      certifications: [certification, { ...certification, id: 'not-saved', title: 'Not bookmarked', saved: false }],
    });
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/certifications/saved-cert?from=saved');
    expect(element.textContent).toContain(certification.title);
    expect(element.textContent).not.toContain('Not bookmarked');

    const store = TestBed.inject(CertificationStore);
    const unsaving = store.setSaved(certification.id, false);
    const request = http.expectOne('/api/certifications/saved-cert/saved');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ saved: false });
    request.flush(null);
    await unsaving;
    await fixture.whenStable();
    expect(element.querySelector('a')).toBeNull();
    expect(element.textContent).toContain('Use the bookmark');
    expect(store.find(certification.id)?.saved).toBe(false);
    http.verify();
  });
});
