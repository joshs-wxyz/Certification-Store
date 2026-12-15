import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import { Certification } from '../../core/models/certification';
import { AiServiceError } from '../../core/models/ai-error';
import { ExperienceLevel, StudyPlanResponse } from '../../core/models/study-plan';
import { StudyPlanApi } from '../../core/services/study-plan.api';
import { StudyPlanStore } from '../../core/services/study-plan.store';
import { AiErrorAlert } from '../../shared/ai-error-alert';
import { StudyPlanView } from './study-plan-view';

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
  private readonly store = inject(StudyPlanStore);
  private inFlight?: Subscription;

  protected readonly loading = signal(false);
  protected readonly error = signal<AiServiceError | null>(null);
  protected readonly result = signal<StudyPlanResponse | null>(null);

  protected readonly form = this.fb.group({
    experienceLevel: this.fb.control<ExperienceLevel>('intermediate'),
    weeks: [6, [Validators.required, Validators.min(1), Validators.max(26)]],
    hoursPerWeek: [5, [Validators.required, Validators.min(1), Validators.max(40)]],
    focusNotes: ['', Validators.maxLength(1000)],
  });

  constructor() {
    effect(
      () => {
        const savedPlan = this.store.load(this.certification().id);
        this.result.set(savedPlan);
      },
      { allowSignalWrites: true },
    );
  }

  /**
   * Generates a study plan, saves the successful response locally, and displays it.
   */
  protected generate(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.inFlight?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);

    const preferences = this.form.getRawValue();
    this.inFlight = this.api
      .generate(this.certification(), {
        experienceLevel: preferences.experienceLevel,
        weeks: Number(preferences.weeks),
        hoursPerWeek: Number(preferences.hoursPerWeek),
        focusNotes: preferences.focusNotes,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          try {
            this.store.save(this.certification().id, response);
            this.result.set(response);
            this.loading.set(false);
          } catch (error: unknown) {
            this.error.set(
              AiServiceError.from(error, 'The study plan was generated but could not be saved.'),
            );
            this.loading.set(false);
          }
        },
        error: (error: unknown) => {
          this.error.set(AiServiceError.from(error, 'The study plan could not be generated. Try again.'));
          this.loading.set(false);
        },
      });
  }

  /**
   * Cancels the active generation request without changing the saved plan.
   */
  protected cancel(): void {
    this.inFlight?.unsubscribe();
    this.loading.set(false);
  }
}