import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { Certification } from './core/models/certification';
import { CertificationStore } from './core/services/certification.store';
import { TrackerStore } from './core/services/tracker.store';
import { CatalogPage } from './features/catalog/catalog-page';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  describe('Catalog search', () => {
    it('filters titles and short descriptions and restores the catalog when cleared', () => {
      const certifications: Certification[] = [
        {
          id: 'cloud',
          title: 'Cloud Architect',
          vendor: 'Example',
          level: 'Professional',
          shortDescription: 'Design infrastructure',
          description: 'Full description for architects',
          intendedFor: ['Engineers'],
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'security',
          title: 'Security Specialist',
          vendor: 'Example',
          level: 'Associate',
          shortDescription: 'Protect cloud systems',
          description: 'Security certification',
          intendedFor: ['Engineers'],
          createdAt: '2026-01-02T00:00:00.000Z',
        },
      ];
      const state = signal(certifications);
      TestBed.configureTestingModule({
        imports: [CatalogPage],
        providers: [
          provideRouter([]),
          {
            provide: CertificationStore,
            useValue: {
              certifications: state,
              count: computed(() => state().length),
              signedIn: signal(false),
              loading: signal(false),
              error: signal(''),
              reload: () => {},
            },
          },
          { provide: TrackerStore, useValue: { statusOf: () => undefined } },
        ],
      });
      const fixture = TestBed.createComponent(CatalogPage);
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const input = element.querySelector<HTMLInputElement>('#catalog-search')!;
      const titles = () => Array.from(element.querySelectorAll('.card__title')).map((title) => title.textContent?.trim());
      const search = (value: string) => {
        input.value = value;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
      };

      expect(titles()).toEqual(['Cloud Architect', 'Security Specialist']);
      search('  ARCHIT  ');
      expect(titles()).toEqual(['Cloud Architect']);
      search('CLOUD');
      expect(titles()).toEqual(['Cloud Architect', 'Security Specialist']);
      search('infrastructure');
      expect(titles()).toEqual(['Cloud Architect']);
      search('architects');
      expect(titles()).toEqual([]);
      expect(element.textContent).toContain('No matching certifications');
      search('');
      expect(titles()).toEqual(['Cloud Architect', 'Security Specialist']);
      search('cloud');
      state.set([certifications[1]]);
      fixture.detectChanges();
      expect(titles()).toEqual(['Security Specialist']);
      state.set([]);
      fixture.detectChanges();
      expect(element.textContent).toContain('No certifications yet');
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('should create the app', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/me')
      .flush({ error: 'Not signed in.' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render the brand name', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/me')
      .flush({ error: 'Not signed in.' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand__name')?.textContent).toContain('Certification Store');
  });
});
