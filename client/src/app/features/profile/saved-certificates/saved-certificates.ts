import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Certification } from '../../../core/models/certification';

@Component({
  selector: 'app-saved-certificates',
  imports: [RouterLink],
  templateUrl: './saved-certificates.html',
  styleUrl: './saved-certificates.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavedCertificates {
  protected readonly certifications = signal<Certification[]>([]);
}