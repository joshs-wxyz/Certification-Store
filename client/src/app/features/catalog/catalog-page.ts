import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NewCertification } from '../../core/models/certification';
import { CertificationStore } from '../../core/services/certification.store';
import { TrackerStore } from '../../core/services/tracker.store';
import { CertificationCard } from './certification-card';
import { CertificationForm } from './certification-form';

type CatalogView = 'all' | 'mine';

@Component({
  selector: 'app-catalog-page',
  imports: [CertificationCard, CertificationForm],
  templateUrl: './catalog-page.html',
  styleUrl: './catalog-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogPage {
  protected readonly store = inject(CertificationStore);
  protected readonly trackers = inject(TrackerStore);
  protected readonly showForm = signal(false);
  protected readonly announcement = signal('');
  protected readonly addError = signal('');
  private readonly selectedView = signal<CatalogView>('all');

  /** Guests only ever see the shared catalog. */
  protected readonly view = computed<CatalogView>(() => (this.store.signedIn() ? this.selectedView() : 'all'));

  /** Catalog entries the user tracks. Trackers whose entry is gone are ignored. */
  protected readonly tracked = computed(() => {
    const byId = this.trackers.byCertificationId();
    return this.store.certifications().filter(({ id }) => byId.has(id));
  });

  protected readonly visible = computed(() => (this.view() === 'mine' ? this.tracked() : this.store.certifications()));
  protected readonly loading = computed(
    () => this.store.loading() || (this.view() === 'mine' && this.trackers.loading()),
  );

  protected selectView(view: CatalogView): void {
    this.selectedView.set(view);
    this.announcement.set(view === 'mine' ? 'Showing your tracked certifications.' : 'Showing all certifications.');
  }

  protected openForm(): void {
    this.addError.set('');
    this.showForm.set(true);
  }

  protected closeForm(): void {
    this.addError.set('');
    this.showForm.set(false);
  }

  protected onAdd(input: NewCertification): void {
    this.addError.set('');
    this.store
      .add(input)
      .then((created) => {
        this.showForm.set(false);
        this.selectedView.set('all');
        this.announcement.set(`Added ${created.title} to the shared catalog.`);
      })
      .catch((error: unknown) => {
        this.addError.set(error instanceof Error ? error.message : 'Could not add the certification.');
      });
  }
}
