import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AiServiceError } from '../core/models/ai-error';

/**
 * Shows a failed AI request: what kind of problem it was (service or answer), a plain-language
 * summary and one line per provider. Project action buttons (e.g. Retry) as content.
 */
@Component({
  selector: 'app-ai-error-alert',
  template: `
    <div class="alert alert--error ai-error" role="alert">
      <p class="ai-error__title">{{ error().title }}</p>
      <p>{{ error().message }}</p>
      @if (error().details.length) {
        <ul class="ai-error__details">
          @for (d of error().details; track $index) {
            <li>
              <strong>{{ d.provider }}</strong>
              <span class="chip chip--neutral">{{ d.category === 'api' ? 'Service' : 'Answer' }}</span>
              {{ d.message }}
            </li>
          }
        </ul>
      }
      <div class="ai-error__actions"><ng-content /></div>
    </div>
  `,
  styles: `
    .ai-error { display: grid; gap: var(--cs-space-2); }
    .ai-error p { margin: 0; }
    .ai-error__title { font-weight: 600; }
    .ai-error__details { margin: 0; padding-left: var(--cs-space-4); display: grid; gap: var(--cs-space-1); }
    .ai-error__details .chip { margin-inline: var(--cs-space-1); }
    .ai-error__actions:empty { display: none; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiErrorAlert {
  readonly error = input.required<AiServiceError>();
}
