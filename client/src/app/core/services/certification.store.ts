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

  readonly certifications = this.state.asReadonly();
  readonly count = computed(() => this.state().length);
  readonly signedIn = computed(() => this.auth.currentUser() !== null);
  readonly loading = signal(true);
  /** Set when the catalog couldn't be loaded. Add/delete errors are thrown to the caller instead. */
  readonly error = signal('');

  constructor() {
    clearLegacyGuestCatalog();
    this.reload();
  }

  find(id: string): Certification | undefined {
    return this.state().find((certification) => certification.id === id);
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

  /** Adds to the shared catalog. Signed-in users only; the server assigns the id. */
  async add(input: NewCertification): Promise<Certification> {
    if (!this.signedIn()) throw new Error('Sign in to add certifications to the catalog.');
    const saved = await firstValueFrom(this.api.add(input));
    this.state.update((list) => [saved, ...list.filter(({ id }) => id !== saved.id)]);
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
