import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TRACKER_STATUSES, TRACKER_STATUS_LABELS, TrackerStatus } from '../../core/models/tracker';
import { CertificationStore } from '../../core/services/certification.store';
import { TrackerStore } from '../../core/services/tracker.store';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { StudyPlanGenerator } from '../study-plan/study-plan-generator';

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

  protected readonly store = inject(CertificationStore);
  protected readonly trackers = inject(TrackerStore);
  private readonly router = inject(Router);

  protected readonly certification = computed(() => this.store.find(this.id()));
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

  protected readonly deleteMessage = computed(() => {
    const title = this.certification()?.title ?? 'This certification';
    const count = this.deleteTrackerCount();
    const impact =
      count === undefined
        ? ' Anyone tracking it will lose their progress.'
        : count === 0
          ? ''
          : ` ${count === 1 ? '1 person tracks it' : `${count} people track it`}; their progress (passed/failed status) will be removed too.`;
    return `“${title}” will be removed from the shared catalog for everyone.${impact} This can’t be undone.`;
  });
  protected readonly savingTracker = signal(false);
  protected readonly trackerError = signal('');
  protected readonly trackerMessage = signal('');

  protected async track(id: string): Promise<void> {
    await this.updateTracker(() => this.trackers.track(id), 'Tracking this certification.');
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
    await this.updateTracker(() => this.trackers.untrack(id), 'Stopped tracking this certification.');
  }

  /** Gets a fresh tracker count, then opens the confirm dialog. Any signed-in user can delete. */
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
      this.trackerError.set(error instanceof Error ? error.message : 'Could not update your tracker.');
      return false;
    } finally {
      this.savingTracker.set(false);
    }
  }
}
