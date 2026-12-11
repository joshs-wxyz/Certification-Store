import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Certification } from '../../../core/models/certification';

@Component({
  selector: 'app-created-certificates',
  imports: [RouterLink],
  templateUrl: './created-certificates.html',
  styleUrl: './created-certificates.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CreatedCertificates {
  protected readonly certifications = signal<Certification[]>([]);
  protected readonly confirmingId = signal<string | null>(null);
}