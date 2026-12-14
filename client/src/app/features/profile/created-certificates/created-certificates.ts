import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CertificationStore } from '../../../core/services/certification.store';
import { ConfirmDialog } from '../../../shared/confirm-dialog';
import { Certification } from '../../../core/models/certification';

@Component({
  selector: 'app-created-certificates',
  imports: [RouterLink, ConfirmDialog],
  templateUrl: './created-certificates.html',
  styleUrl: './created-certificates.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CreatedCertificates {
  protected readonly store = inject(CertificationStore);
  protected readonly certifications = computed(() =>
    this.store.certifications().filter(({ id }) => !this.store.isUnsaved(id)),
  );
  protected readonly deleting = signal(false);
  protected readonly selectedCertification = signal<Certification | null>(null);
  protected readonly deleteMessage = computed(() => {
    const title = this.selectedCertification()?.title;
    return title
      ? `“${title}” will be removed from your catalog. This can’t be undone.`
      : 'This certificate will be removed from your catalog. This can’t be undone.';
  });
  private readonly confirmDelete = viewChild.required<ConfirmDialog>('confirmDelete');

  protected requestDelete(certification: Certification): void {
    if (!this.store.signedIn() || this.deleting()) return;
    this.selectedCertification.set(certification);
    this.confirmDelete().open();
  }

  protected cancelDelete(): void {
    this.selectedCertification.set(null);
  }

  protected async deleteSelected(): Promise<void> {
    const certification = this.selectedCertification();
    if (!certification || !this.store.signedIn() || this.deleting()) return;

    this.deleting.set(true);
    try {
      await this.store.remove(certification.id);
      this.selectedCertification.set(null);
    } catch {
      // CertificationStore exposes the failure through accountError.
    } finally {
      this.deleting.set(false);
    }
  }
}