import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TRACKER_STATUS_CHIP, TRACKER_STATUS_LABELS } from '../../../core/models/tracker';
import { CertificationStore } from '../../../core/services/certification.store';
import { TrackerStore } from '../../../core/services/tracker.store';

/** Catalog entries the signed-in user saved (their trackers), with their status. */
@Component({
  selector: 'app-saved-certificates',
  imports: [RouterLink],
  templateUrl: './saved-certificates.html',
  styleUrl: './saved-certificates.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavedCertificates {
  private readonly store = inject(CertificationStore);
  protected readonly trackers = inject(TrackerStore);
  protected readonly statusLabels = TRACKER_STATUS_LABELS;
  protected readonly statusChip = TRACKER_STATUS_CHIP;

  /** Most recently updated first. Trackers whose catalog entry is gone are skipped. */
  protected readonly certifications = computed(() =>
    this.trackers.trackers().flatMap((tracker) => {
      const certification = this.store.find(tracker.certificationId);
      return certification ? [{ certification, status: tracker.status }] : [];
    }),
  );
  protected readonly loading = computed(() => this.store.loading() || this.trackers.loading());
  protected readonly loadError = computed(() => this.store.error() || this.trackers.error());

  protected retry(): void {
    if (this.store.error()) this.store.reload();
    if (this.trackers.error()) this.trackers.reload();
  }
}
