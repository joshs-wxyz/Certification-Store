import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Certification } from '../../core/models/certification';
import { TRACKER_STATUS_LABELS, TrackerStatus } from '../../core/models/tracker';

/** Chip style per tracker status. */
const STATUS_CHIP: Record<TrackerStatus, string> = {
  in_progress: 'chip--neutral',
  passed: 'chip--success',
  failed: 'chip--error',
};

/**
 * Catalog panel. The whole card links to the details page, where users track it and its creator can
 * delete it. `status` is the signed-in user's tracker status, when they track it.
 */
@Component({
  selector: 'app-certification-card',
  imports: [RouterLink],
  template: `
    <article class="card">
      <div class="card__meta">
        <span class="card__chips">
          <span class="chip">{{ certification().level }}</span>
          @if (certification().unverified) {
            <span class="chip chip--warning" title="Added manually; not verified by AI">Unverified</span>
          }
          @if (status(); as current) {
            <span class="chip" [class]="statusClass()">
              <span class="visually-hidden">Your status: </span>{{ statusLabels[current] }}
            </span>
          }
        </span>
        <span class="card__vendor">{{ certification().vendor }}</span>
      </div>

      <h2 class="card__title">
        <a class="card__link" [routerLink]="['/certifications', certification().id]">{{ certification().title }}</a>
      </h2>
      <p class="card__desc">{{ certification().shortDescription }}</p>

      <div class="card__footer">
        <span class="card__cta" aria-hidden="true">View details →</span>

      </div>
    </article>
  `,
  styles: `
    :host { display: flex; width: 100%; }

    .card {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: var(--cs-space-3);
      width: 100%;
      padding: var(--cs-space-5);
      background: var(--cs-color-surface);
      border: 1px solid var(--cs-color-border);
      border-top: 3px solid var(--cs-color-primary);
      border-radius: var(--cs-radius-lg);
      box-shadow: var(--cs-shadow-1);
      transition: transform 150ms ease, box-shadow 150ms ease, border-color 150ms ease;

      &:hover,
      &:focus-within {
        transform: translateY(-2px);
        box-shadow: var(--cs-shadow-3);
        border-color: var(--cs-color-primary);
      }
    }

    .card__meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--cs-space-2);
    }

    .card__chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--cs-space-1);
    }

    .card__vendor {
      font-size: var(--cs-text-xs);
      color: var(--cs-color-text-muted);
      text-align: right;
    }

    .card__title {
      margin: 0;
      font-size: var(--cs-text-lg);
    }

    .card__link {
      color: var(--cs-color-text);
      text-decoration: none;

      /* Stretch the link over the whole card. */
      &::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: inherit;
      }

      &:focus-visible { outline: none; }
      &:focus-visible::after { outline: 2px solid var(--cs-color-focus-ring); outline-offset: 2px; }
    }

    .card__desc {
      flex: 1;
      margin: 0;
      color: var(--cs-color-text-muted);
      font-size: var(--cs-text-sm);
    }

    .card__footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--cs-space-2);
      min-height: 2rem;
    }

    .card__cta {
      font-size: var(--cs-text-sm);
      font-weight: 600;
      color: var(--cs-color-primary);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CertificationCard {
  readonly certification = input.required<Certification>();
  readonly status = input<TrackerStatus | undefined>(undefined);
  protected readonly statusLabels = TRACKER_STATUS_LABELS;
  protected readonly statusClass = computed(() => {
    const status = this.status();
    return status ? STATUS_CHIP[status] : '';
  });
}