import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AuthApi } from '../../core/services/auth.api';
import { SavedCertificates } from './saved-certificates/saved-certificates';
import { CreatedCertificates } from './created-certificates/created-certificates';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-profile',
  imports: [SavedCertificates, CreatedCertificates, RouterLink],
  templateUrl: './profile.html',
  styleUrl: './profile.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Profile {
  protected readonly auth = inject(AuthApi);
  protected readonly activeTab = signal<'saved' | 'created'>('saved');
  protected readonly confirmingId = signal<string | null>(null);
}
