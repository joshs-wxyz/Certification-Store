import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthApi } from './auth.api';
import { TrackerApi } from './tracker.api';
import { Tracker, TrackerStatus } from '../models/tracker';

/** The signed-in user's trackers. Empty for guests; cleared on sign-out. */
@Injectable({ providedIn: 'root' })
export class TrackerStore {
  private readonly auth = inject(AuthApi);
  private readonly api = inject(TrackerApi);
  private readonly state = signal<Tracker[]>([]);
  private loadedForUser: number | null | undefined = undefined;
  private loadVersion = 0;

  readonly trackers = this.state.asReadonly();
  readonly byCertificationId = computed(
    () => new Map(this.state().map((tracker) => [tracker.certificationId, tracker] as const)),
  );
  readonly loading = signal(false);
  /** Set when the trackers couldn't be loaded. Changes throw to the caller instead. */
  readonly error = signal('');

  constructor() {
    effect(() => {
      if (!this.auth.sessionReady()) return;
      const userId = this.auth.currentUser()?.id ?? null;
      if (userId === this.loadedForUser) return;
      this.loadedForUser = userId;
      if (userId === null) {
        this.loadVersion++;
        this.state.set([]);
        this.error.set('');
        this.loading.set(false);
        return;
      }
      this.reload();
    });
  }

  statusOf(certificationId: string): TrackerStatus | undefined {
    return this.byCertificationId().get(certificationId)?.status;
  }

  reload(): void {
    if (this.auth.currentUser() === null) return;
    const version = ++this.loadVersion;
    this.state.set([]);
    this.loading.set(true);
    this.error.set('');
    this.api.list().subscribe({
      next: (trackers) => {
        if (version !== this.loadVersion) return;
        this.state.set(trackers);
        this.loading.set(false);
      },
      error: (error: Error) => {
        if (version !== this.loadVersion) return;
        this.error.set(error.message);
        this.loading.set(false);
      },
    });
  }

  /** Links a catalog entry to the user's account. New trackers start "in progress". */
  track(certificationId: string): Promise<Tracker> {
    return this.setStatus(certificationId, 'in_progress');
  }

  async setStatus(certificationId: string, status: TrackerStatus): Promise<Tracker> {
    const userId = this.requireUser();
    const saved = await firstValueFrom(this.api.set(certificationId, status));
    if (this.auth.currentUser()?.id === userId) {
      this.state.update((list) => [saved, ...list.filter((t) => t.certificationId !== certificationId)]);
    }
    return saved;
  }

  async untrack(certificationId: string): Promise<void> {
    const userId = this.requireUser();
    await firstValueFrom(this.api.remove(certificationId));
    if (this.auth.currentUser()?.id === userId) this.forget(certificationId);
  }

  /** Drops a tracker locally, e.g. after its catalog entry was deleted (the server cascades). */
  forget(certificationId: string): void {
    this.state.update((list) => list.filter((t) => t.certificationId !== certificationId));
  }

  private requireUser(): number {
    const userId = this.auth.currentUser()?.id;
    if (userId === undefined) throw new Error('Sign in to track certifications.');
    return userId;
  }
}
