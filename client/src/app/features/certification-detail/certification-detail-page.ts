import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CertificationStore } from '../../core/services/certification.store';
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
  readonly from = input<string>();

  protected readonly backUrl = computed(() => this.from() === 'created' ? '/profile' : '/');
  protected readonly backQueryParams = computed(() => this.from() === 'created' ? { tab: 'created' } : null);
  protected readonly backLabel = computed(() =>
    this.from() === 'created' ? 'Created Certificates' : 'All certifications',
  );
  protected readonly store = inject(CertificationStore);
  protected readonly certification = computed(() => this.store.find(this.id()));
  protected readonly deleting = signal(false);
  private readonly router = inject(Router);

  /** Called after the user confirms in the dialog. Deleting is for signed-in users only. */
  protected async delete(id: string): Promise<void> {
    if (!this.store.signedIn() || this.deleting()) return;
    this.deleting.set(true);
    try {
      await this.store.remove(id);
      await this.router.navigateByUrl('/');
    } catch {
      // The store sets accountError, which this page shows in place of the details.
    } finally {
      this.deleting.set(false);
    }
  }
}
