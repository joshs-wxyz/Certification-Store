import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { NewCertification } from '../../core/models/certification';
import { CertificationStore } from '../../core/services/certification.store';
import { CertificationCard } from './certification-card';
import { CertificationForm } from './certification-form';

@Component({
  selector: 'app-catalog-page',
  imports: [CertificationCard, CertificationForm, ReactiveFormsModule],
  templateUrl: './catalog-page.html',
  styleUrl: './catalog-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogPage {
  protected readonly store = inject(CertificationStore);
  protected readonly searchControl = inject(NonNullableFormBuilder).control('');
  private readonly searchText = toSignal(this.searchControl.valueChanges, { initialValue: '' });
  protected readonly searchQuery = computed(() => this.searchText().trim().toLowerCase());
  protected readonly filteredCertifications = computed(() => {
    const query = this.searchQuery();
    return this.store.certifications().filter(
      (certification) =>
        certification.title.toLowerCase().includes(query) ||
        certification.shortDescription.toLowerCase().includes(query),
    );
  });
  protected readonly showForm = signal(false);
  protected readonly announcement = signal('');
  protected readonly savingIds = signal<ReadonlySet<string>>(new Set());

  protected onAdd(input: NewCertification): void {
    this.store
      .add(input)
      .then((created) => {
        this.showForm.set(false);
        this.announcement.set(`Added ${created.title}.`);
      })
      .catch(() => {});
  }

  protected reloadAccountCatalog(): void {
    this.store.reloadAccountCatalog();
  }
}
