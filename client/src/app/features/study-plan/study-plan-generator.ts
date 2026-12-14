import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators, type ValidatorFn } from '@angular/forms';
import { Subscription } from 'rxjs';
import { Certification } from '../../core/models/certification';
import { ExperienceLevel, StudyPlanResponse } from '../../core/models/study-plan';
import { AiServiceError } from '../../core/models/ai-error';
import { StudyPlanApi } from '../../core/services/study-plan.api';
import { AiErrorAlert } from '../../shared/ai-error-alert';
import { StudyPlanView } from './study-plan-view';

const learningUrlValidator: ValidatorFn = ({ value }) => {
  const text = value.trim();
  if (!text) return null;
  const url = URL.parse(text);
  return url?.protocol === 'https:' && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(url.hostname)
    && !url.username && !url.password ? null : { learningUrl: true };
};

@Component({
  selector: 'app-study-plan-generator',
  imports: [ReactiveFormsModule, StudyPlanView, AiErrorAlert],
  templateUrl: './study-plan-generator.html',
  styleUrl: './study-plan-generator.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudyPlanGenerator {
  readonly certification = input.required<Certification>();

  private readonly api = inject(StudyPlanApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);
  private inFlight?: Subscription;

  protected readonly loading = signal(false);
  protected readonly error = signal<AiServiceError | null>(null);
  protected readonly result = signal<StudyPlanResponse | null>(null);

  protected readonly form = this.fb.group({
    experienceLevel: this.fb.control<ExperienceLevel>('intermediate'),
    weeks: [6, [Validators.required, Validators.min(1), Validators.max(26)]],
    hoursPerWeek: [5, [Validators.required, Validators.min(1), Validators.max(40)]],
    focusNotes: ['', Validators.maxLength(1000)],
    learningUrl: ['', [Validators.maxLength(2048), learningUrlValidator]],
  });

  protected generate(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.inFlight?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);

    const v = this.form.getRawValue();
    this.inFlight = this.api
      .generate(this.certification(), {
        experienceLevel: v.experienceLevel,
        weeks: Number(v.weeks),
        hoursPerWeek: Number(v.hoursPerWeek),
        focusNotes: v.focusNotes,
        learningUrl: v.learningUrl.trim() || undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.result.set(res);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(AiServiceError.from(err, 'The study plan could not be generated. Try again.'));
          this.loading.set(false);
        },
      });
  }

  protected cancel(): void {
    this.inFlight?.unsubscribe();
    this.loading.set(false);
  }
}
