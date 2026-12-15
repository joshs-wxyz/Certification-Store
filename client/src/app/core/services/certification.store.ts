import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthApi } from './auth.api';
import { CertificationApi } from './certification.api';
import { Certification, NewCertification } from '../models/certification';

/** Key of the old guest catalog in localStorage. Only used to clear stale data once. */
export const LEGACY_GUEST_CATALOG_KEY = 'cs.certifications.v1';

/** The shared catalog every visitor browses. It's the same for everyone, so it loads once. */
@Injectable({ providedIn: 'root' })
export class CertificationStore {
  private readonly auth = inject(AuthApi);
  private readonly api = inject(CertificationApi);
  private readonly state = signal<Certification[]>([]);
  private loadVersion = 0;
  private readonly createdIds = signal<ReadonlySet<string>>(new Set());
  private createdVersion = 0;

  readonly certifications = this.state.asReadonly();
  readonly count = computed(() => this.state().length);
  readonly signedIn = computed(() => this.auth.currentUser() !== null);
  readonly isSuperAdmin = computed(() => this.auth.currentUser()?.isSuperAdmin === true);
  readonly loading = signal(true);
  /** Set when the catalog couldn't be loaded. Add/delete errors are thrown to the caller instead. */
  readonly error = signal('');

  /** Catalog entries the signed-in user added. Filled by `loadCreated()`; deleted entries drop out. */
  readonly created = computed(() => {
    const ids = this.createdIds();
    return this.state().filter(({ id }) => ids.has(id));
  });
  readonly createdLoading = signal(false);
  readonly createdError = signal('');

  constructor() {
    clearLegacyGuestCatalog();
    this.reload();
  }

  find(id: string): Certification | undefined {
    return this.state().find((certification) => certification.id === id);
  }

  isCreatedByCurrentUser(id: string): boolean {
    return this.createdIds().has(id);
  }

  reload(): void {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.error.set('');
    this.api.list().subscribe({
      next: (certifications) => {
        if (version !== this.loadVersion) return;
        this.state.set(certifications);
        this.loading.set(false);
      },
      error: (error: Error) => {
        if (version !== this.loadVersion) return;
        this.error.set(error.message);
        this.loading.set(false);
      },
    });
  }

  /**
   * Loads which entries the signed-in user added. Called by the profile's Created tab each time it
   * opens, so it always matches the current account. Clears the list first, so another account's
   * entries never show.
   */
  loadCreated(): void {
    const version = ++this.createdVersion;
    this.createdIds.set(new Set());
    this.createdError.set('');
    if (!this.signedIn()) {
      this.createdLoading.set(false);
      return;
    }
    this.createdLoading.set(true);
    this.api.listCreatedIds().subscribe({
      next: (ids) => {
        if (version !== this.createdVersion) return;
        this.createdIds.set(new Set(ids));
        this.createdLoading.set(false);
      },
      error: (error: Error) => {
        if (version !== this.createdVersion) return;
        this.createdError.set(error.message);
        this.createdLoading.set(false);
      },
    });
  }

  /** Adds to the shared catalog. Signed-in users only; the server assigns the id. */
  async add(input: NewCertification): Promise<Certification> {
    if (!this.signedIn()) throw new Error('Sign in to add certifications to the catalog.');
    const saved = await firstValueFrom(this.api.add(input));
    this.state.update((list) => [saved, ...list.filter(({ id }) => id !== saved.id)]);
    this.createdIds.update((ids) => new Set(ids).add(saved.id));
    return saved;
  }

  /** How many users track an entry right now, or undefined when it couldn't be fetched. */
  async trackerCount(id: string): Promise<number | undefined> {
    try {
      return (await firstValueFrom(this.api.get(id))).trackerCount;
    } catch {
      return undefined;
    }
  }

  /** Deletes from the shared catalog for everyone, with every user's tracker for it. Signed-in users only. */
  async remove(id: string): Promise<void> {
    await firstValueFrom(this.api.remove(id));
    this.state.update((list) => list.filter((certification) => certification.id !== id));
  }
}

function clearLegacyGuestCatalog(): void {
  try {
    localStorage.removeItem(LEGACY_GUEST_CATALOG_KEY);
  } catch {
    // Storage can be unavailable (privacy mode, disabled cookies); nothing to clean up then.
  }
}
