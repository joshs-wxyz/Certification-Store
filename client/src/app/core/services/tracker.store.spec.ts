import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { Tracker } from '../models/tracker';
import { AuthApi } from './auth.api';
import { TrackerStore } from './tracker.store';

describe('TrackerStore', () => {
  const tracker = (certificationId: string, status: Tracker['status']): Tracker => ({
    certificationId,
    status,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  });

  let http: HttpTestingController;
  let auth: AuthApi;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthApi);
  });

  afterEach(() => http.verify());

  function signIn(id = 7) {
    auth.currentUser.set({ id, name: 'Jordan', email: 'jordan@example.com' });
    auth.sessionReady.set(true);
    TestBed.tick();
  }

  it('makes no requests for guests and stays empty', async () => {
    auth.sessionReady.set(true);
    const store = TestBed.inject(TrackerStore);
    TestBed.tick();
    http.expectNone('/api/trackers');
    expect(store.trackers()).toEqual([]);
    await expect(store.track('az-900')).rejects.toThrow('Sign in to track certifications.');
  });

  it('loads the user’s trackers and looks them up by certification', () => {
    const store = TestBed.inject(TrackerStore);
    signIn();
    http.expectOne({ method: 'GET', url: '/api/trackers' }).flush({ trackers: [tracker('az-900', 'passed')] });

    expect(store.statusOf('az-900')).toBe('passed');
    expect(store.statusOf('other')).toBeUndefined();
  });

  it('tracks as in progress, then updates the status in place', async () => {
    const store = TestBed.inject(TrackerStore);
    signIn();
    http.expectOne('/api/trackers').flush({ trackers: [] });

    const tracking = store.track('az-900');
    const put = http.expectOne({ method: 'PUT', url: '/api/trackers/az-900' });
    expect(put.request.body).toEqual({ status: 'in_progress' });
    put.flush({ tracker: tracker('az-900', 'in_progress') });
    await tracking;
    expect(store.statusOf('az-900')).toBe('in_progress');

    const passing = store.setStatus('az-900', 'failed');
    http.expectOne('/api/trackers/az-900').flush({ tracker: tracker('az-900', 'failed') });
    await passing;
    expect(store.trackers()).toEqual([tracker('az-900', 'failed')]);
  });

  it('untracks through the API', async () => {
    const store = TestBed.inject(TrackerStore);
    signIn();
    http.expectOne('/api/trackers').flush({ trackers: [tracker('az-900', 'passed')] });

    const untracking = store.untrack('az-900');
    http.expectOne({ method: 'DELETE', url: '/api/trackers/az-900' }).flush(null, { status: 204, statusText: 'No Content' });
    await untracking;
    expect(store.trackers()).toEqual([]);
  });

  it('clears trackers on sign-out and loads the next user’s on sign-in', () => {
    const store = TestBed.inject(TrackerStore);
    signIn(7);
    http.expectOne('/api/trackers').flush({ trackers: [tracker('az-900', 'passed')] });

    auth.currentUser.set(null);
    TestBed.tick();
    expect(store.trackers()).toEqual([]);

    signIn(8);
    http.expectOne('/api/trackers').flush({ trackers: [] });
    expect(store.statusOf('az-900')).toBeUndefined();
  });

});
