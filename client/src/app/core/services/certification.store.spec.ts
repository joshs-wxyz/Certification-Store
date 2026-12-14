import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { Certification } from '../models/certification';
import { AuthApi } from './auth.api';
import { LEGACY_GUEST_CATALOG_KEY, CertificationStore } from './certification.store';

describe('CertificationStore (shared catalog)', () => {
  const input = {
    title: 'Internal Security Champion',
    vendor: 'Acme',
    level: 'Foundational' as const,
    shortDescription: 'Short',
    description: 'Long',
    intendedFor: ['Developers'],
  };
  const existing: Certification = { ...input, id: 'existing-cert', createdAt: '2026-12-01T00:00:00.000Z' };

  let http: HttpTestingController;
  let auth: AuthApi;

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthApi);
  });

  afterEach(() => http.verify());

  function signIn() {
    auth.currentUser.set({ id: 7, name: 'Jordan', email: 'jordan@example.com' });
    auth.sessionReady.set(true);
  }

  /** Creates the store and answers its initial catalog request. */
  function loaded(certifications: Certification[] = [existing]) {
    const store = TestBed.inject(CertificationStore);
    http.expectOne({ method: 'GET', url: '/api/catalog' }).flush({ certifications });
    return store;
  }

  it('loads the shared catalog from the API, not browser storage, and clears the old guest catalog', () => {
    localStorage.setItem(LEGACY_GUEST_CATALOG_KEY, JSON.stringify([{ ...existing, id: 'stale' }]));
    const store = TestBed.inject(CertificationStore);
    expect(store.loading()).toBe(true);

    http.expectOne('/api/catalog').flush({ certifications: [existing] });
    expect(store.certifications()).toEqual([existing]);
    expect(store.loading()).toBe(false);
    expect(localStorage.getItem(LEGACY_GUEST_CATALOG_KEY)).toBeNull();
  });

  it('reports a load failure and recovers on reload', () => {
    const store = TestBed.inject(CertificationStore);
    http.expectOne('/api/catalog').flush({ error: 'Database unavailable.' }, { status: 500, statusText: 'Error' });
    expect(store.error()).toBe('Database unavailable.');

    store.reload();
    http.expectOne('/api/catalog').flush({ certifications: [] });
    expect(store.error()).toBe('');
  });

  it('adds through the API without sending an id, and shows the saved entry first', async () => {
    signIn();
    const store = loaded();

    const adding = store.add(input);
    const request = http.expectOne({ method: 'POST', url: '/api/catalog' });
    expect(request.request.body).toEqual(input);
    const saved = { ...input, id: 'server-id', createdAt: '2026-12-09T00:00:00.000Z' };
    request.flush({ certification: saved });

    expect(await adding).toEqual(saved);
    expect(store.certifications()).toEqual([saved, existing]);
    expect(localStorage.length).toBe(0);
  });

  it('refuses to add for guests without calling the API', async () => {
    const store = loaded([]);
    await expect(store.add(input)).rejects.toThrow('Sign in to add certifications to the catalog.');
  });

  it('fetches a fresh tracker count for an entry', async () => {
    const store = loaded();
    const counting = store.trackerCount(existing.id);
    http.expectOne({ method: 'GET', url: '/api/catalog/existing-cert' }).flush({ certification: { ...existing, trackerCount: 2 } });
    expect(await counting).toBe(2);
  });

  it('lists the entries the signed-in user added, including new ones, and none for guests', async () => {
    const other: Certification = { ...existing, id: 'other-cert', title: 'Other' };
    const store = loaded([existing, other]);
    store.loadCreated();
    http.expectNone('/api/my/created-certifications');
    expect(store.created()).toEqual([]);

    signIn();
    store.loadCreated();
    expect(store.createdLoading()).toBe(true);
    http.expectOne({ method: 'GET', url: '/api/my/created-certifications' }).flush({ ids: ['existing-cert'] });
    expect(store.created()).toEqual([existing]);
    expect(store.createdLoading()).toBe(false);

    const adding = store.add(input);
    const saved = { ...input, id: 'server-id', createdAt: '2026-12-09T00:00:00.000Z' };
    http.expectOne({ method: 'POST', url: '/api/catalog' }).flush({ certification: saved });
    await adding;
    expect(store.created()).toEqual([saved, existing]);

    store.loadCreated();
    http
      .expectOne('/api/my/created-certifications')
      .flush({ error: 'Database unavailable.' }, { status: 500, statusText: 'Error' });
    expect(store.createdError()).toBe('Database unavailable.');
    expect(store.created()).toEqual([]);
  });

  it('removes only after the server confirms, and passes the server message on failure', async () => {
    signIn();
    const store = loaded();

    const refused = store.remove(existing.id);
    http
      .expectOne({ method: 'DELETE', url: '/api/catalog/existing-cert' })
      .flush({ error: 'Certification not found.' }, { status: 404, statusText: 'Not Found' });
    await expect(refused).rejects.toThrow('Certification not found.');
    expect(store.certifications()).toEqual([existing]);

    const removing = store.remove(existing.id);
    http.expectOne({ method: 'DELETE', url: '/api/catalog/existing-cert' }).flush(null, { status: 204, statusText: 'No Content' });
    await removing;
    expect(store.certifications()).toEqual([]);
  });
});
