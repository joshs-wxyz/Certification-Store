import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CertificationStore } from '../../../core/services/certification.store';
import { TrackerStore } from '../../../core/services/tracker.store';
import { ConfirmDialog } from '../../../shared/confirm-dialog';
import { catalogDeleteMessage } from '../../../shared/catalog-delete-message';
import { Certification } from '../../../core/models/certification';

/** Shared catalog entries the signed-in user added. Deleting one removes it for everyone. */
@Component({
  selector: 'app-created-certificates',
  imports: [RouterLink, ConfirmDialog],
  templateUrl: './created-certificates.html',
  styleUrl: './created-certificates.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CreatedCertificates {
  protected readonly store = inject(CertificationStore);
  private readonly trackers = inject(TrackerStore);
  protected readonly certifications = this.store.created;
  protected readonly loading = computed(() => this.store.loading() || this.store.createdLoading());
  protected readonly loadError = computed(() => this.store.error() || this.store.createdError());
  protected readonly deleting = signal(false);
  /** True while fetching the tracker count before the delete dialog opens. */
  protected readonly checkingDelete = signal(false);
  protected readonly deleteError = signal('');
  protected readonly selectedCertification = signal<Certification | null>(null);
  private readonly deleteTrackerCount = signal<number | undefined>(undefined);
  protected readonly deleteMessage = computed(() =>
    catalogDeleteMessage(this.selectedCertification()?.title, this.deleteTrackerCount()),
  );
  private readonly confirmDelete = viewChild.required<ConfirmDialog>('confirmDelete');

  constructor() {
    this.store.loadCreated();
  }

  protected retry(): void {
    if (this.store.error()) this.store.reload();
    this.store.loadCreated();
  }

  /** Gets a fresh tracker count, then opens the confirm dialog. */
  protected async requestDelete(certification: Certification): Promise<void> {
    if (!this.store.signedIn() || this.deleting() || this.checkingDelete()) return;
    this.selectedCertification.set(certification);
    this.deleteError.set('');
    this.checkingDelete.set(true);
    try {
      this.deleteTrackerCount.set(await this.store.trackerCount(certification.id));
    } finally {
      this.checkingDelete.set(false);
    }
    this.confirmDelete().open();
  }

  protected cancelDelete(): void {
    this.selectedCertification.set(null);
  }

  protected async deleteSelected(): Promise<void> {
    const certification = this.selectedCertification();
    if (!certification || !this.store.signedIn() || this.deleting()) return;

    this.deleting.set(true);
    this.deleteError.set('');
    try {
      await this.store.remove(certification.id);
      this.trackers.forget(certification.id);
      this.selectedCertification.set(null);
    } catch (error) {
      this.deleteError.set(error instanceof Error ? error.message : 'Could not delete the certificate.');
    } finally {
      this.deleting.set(false);
    }
  }
}
