import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CertificationStore } from '../../core/services/certification.store';
import { StudyPlanGenerator } from '../study-plan/study-plan-generator';

@Component({
  selector: 'app-certification-detail-page',
  imports: [RouterLink, StudyPlanGenerator],
  templateUrl: './certification-detail-page.html',
  styleUrl: './certification-detail-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CertificationDetailPage {
  /** Bound from the `:id` route param via withComponentInputBinding(). */
  readonly id = input.required<string>();
  readonly from = input<string>();

  protected readonly backTab = computed(() => {
    const from = this.from();
    return from === 'created' || from === 'saved' ? from : null;
  });
  protected readonly backUrl = computed(() => this.backTab() ? '/profile' : '/');
  protected readonly backQueryParams = computed(() => {
    const tab = this.backTab();
    return tab ? { tab } : null;
  });
  protected readonly backLabel = computed(() =>
    this.backTab() === 'created' ? 'Created Certificates'
      : this.backTab() === 'saved' ? 'Saved Certificates' : 'All certifications',
  );
  protected readonly store = inject(CertificationStore);
  protected readonly certification = computed(() => this.store.find(this.id()));
  protected readonly saving = signal(false);
  protected readonly saveError = signal('');

  protected async toggleSaved(id: string): Promise<void> {
    if (!this.store.signedIn() || this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    try {
      await this.store.setSaved(id, !this.store.isSaved(id));
    } catch (error) {
      this.saveError.set(error instanceof Error ? error.message : 'Could not update the saved certification. Try again.');
    } finally {
      this.saving.set(false);
    }
  }
}
