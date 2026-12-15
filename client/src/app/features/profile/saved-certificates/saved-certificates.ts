import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CertificationStore } from '../../../core/services/certification.store';

@Component({
  selector: 'app-saved-certificates',
  imports: [RouterLink],
  templateUrl: './saved-certificates.html',
  styleUrl: './saved-certificates.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavedCertificates {
  protected readonly store = inject(CertificationStore);
  protected readonly certifications = this.store.savedCertifications;
}