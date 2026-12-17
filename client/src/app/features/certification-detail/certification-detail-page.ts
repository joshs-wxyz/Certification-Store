import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TRACKER_STATUSES, TRACKER_STATUS_LABELS, TrackerStatus } from '../../core/models/tracker';
import { CertificationStore } from '../../core/services/certification.store';
import { TrackerStore } from '../../core/services/tracker.store';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { catalogDeleteMessage } from '../../shared/catalog-delete-message';
import { StudyPlanGenerator } from '../study-plan/study-plan-generator';
import { examRegistration } from './exam-registration';

@Component({
  selector: 'app-certification-detail-page',
  imports: [RouterLink, StudyPlanGenerator, ConfirmDialog],
  templateUrl: './certification-detail-page.html',
  styleUrl: './certification-detail-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CertificationDetailPage {
  /** Bound from the `:id` route param via withComponentInputBinding(). */
  readonly id = input.required<string>();
  /** `created` or `saved` when opened from that profile tab, so Back returns there. */
  readonly from = input<string>();

  /** The profile tab this page was opened from, if any. */
  private readonly fromTab = computed(() => {
    const from = this.from();
    return from === 'created' || from === 'saved' ? from : null;
  });
  protected readonly backUrl = computed(() => (this.fromTab() ? '/profile' : '/'));
  protected readonly backQueryParams = computed(() => {
    const tab = this.fromTab();
    return tab ? { tab } : null;
  });
  protected readonly backLabel = computed(() => {
    const tab = this.fromTab();
    return tab === 'created' ? 'Created Certificates' : tab === 'saved' ? 'Saved Certificates' : 'All certifications';
  });
  protected readonly store = inject(CertificationStore);
  protected readonly trackers = inject(TrackerStore);
  private readonly router = inject(Router);

  protected readonly certification = computed(() => this.store.find(this.id()));
  protected readonly registration = computed(() => {
    const certification = this.certification();
    return certification && examRegistration(certification);
  });
  protected readonly canDelete = computed(
    () => this.store.signedIn()
      && (this.store.isSuperAdmin() || this.store.isCreatedByCurrentUser(this.id())),
  );
  /** The signed-in user's status for this certification, or undefined when they don't track it. */
  protected readonly status = computed(() => this.trackers.statusOf(this.id()));
  protected readonly statuses = TRACKER_STATUSES;
  protected readonly statusLabels = TRACKER_STATUS_LABELS;

  protected readonly deleting = signal(false);
  protected readonly deleteError = signal('');
  /** True while fetching the tracker count before the delete dialog opens. */
  protected readonly checkingDelete = signal(false);
  /** Fresh count for the dialog; undefined when it couldn't be fetched. */
  private readonly deleteTrackerCount = signal<number | undefined>(undefined);

  protected readonly deleteMessage = computed(() =>
    catalogDeleteMessage(this.certification()?.title, this.deleteTrackerCount()),
  );
  protected readonly savingTracker = signal(false);
  protected readonly trackerError = signal('');
  protected readonly trackerMessage = signal('');

  constructor() {
    effect(() => {
      if (this.store.signedIn() && !this.store.isSuperAdmin()) this.store.loadCreated();
    });
  }

  protected async track(id: string): Promise<void> {
    await this.updateTracker(() => this.trackers.track(id), 'Saved this certification.');
  }

  protected async changeStatus(event: Event, id: string, status: TrackerStatus): Promise<void> {
    const radio = event.target as HTMLInputElement;
    const saved = await this.updateTracker(
      () => this.trackers.setStatus(id, status),
      `Status saved: ${TRACKER_STATUS_LABELS[status]}.`,
    );
    if (!saved) {
      // The radio already shows the new choice; put it back to the saved status.
      const current = this.status();
      radio.closest('fieldset')?.querySelectorAll('input').forEach((input) => (input.checked = input.value === current));
    }
  }

  /** Called after the user confirms in the dialog. */
  protected async untrack(id: string): Promise<void> {
    await this.updateTracker(() => this.trackers.untrack(id), 'Removed this certification from your saved certificates.');
  }

  /** Gets a fresh tracker count, then opens the confirm dialog. */
  protected async openDelete(id: string, dialog: ConfirmDialog): Promise<void> {
    if (this.checkingDelete() || this.deleting()) return;
    this.checkingDelete.set(true);
    this.deleteError.set('');
    try {
      this.deleteTrackerCount.set(await this.store.trackerCount(id));
    } finally {
      this.checkingDelete.set(false);
    }
    dialog.open();
  }

  /** Called after the user confirms in the dialog. Deletes for everyone, including other users' trackers. */
  protected async delete(id: string): Promise<void> {
    if (!this.store.signedIn() || this.deleting()) return;
    this.deleting.set(true);
    this.deleteError.set('');
    try {
      await this.store.remove(id);
      this.trackers.forget(id);
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.deleteError.set(error instanceof Error ? error.message : 'Could not delete the certification.');
    } finally {
      this.deleting.set(false);
    }
  }

  private async updateTracker(change: () => Promise<unknown>, success: string): Promise<boolean> {
    if (this.savingTracker()) return false;
    this.savingTracker.set(true);
    this.trackerError.set('');
    this.trackerMessage.set('');
    try {
      await change();
      this.trackerMessage.set(success);
      return true;
    } catch (error) {
      this.trackerError.set(error instanceof Error ? error.message : 'Could not update your saved certificates.');
      return false;
    } finally {
      this.savingTracker.set(false);
    }
  }
}
