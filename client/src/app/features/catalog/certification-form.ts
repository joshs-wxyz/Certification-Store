import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subscription, map, merge } from 'rxjs';
import { CERTIFICATION_LEVELS, CertificationLevel, NewCertification } from '../../core/models/certification';
import {
  CertificationValidation,
  CertificationValidationResponse,
  WebSearchInfo,
} from '../../core/models/certification-validation';
import { AiServiceError } from '../../core/models/ai-error';
import { providerLabel } from '../../core/services/ai-error';
import { CertificationValidationApi } from '../../core/services/certification-validation.api';
import { AiErrorAlert } from '../../shared/ai-error-alert';
import { ConfirmDialog } from '../../shared/confirm-dialog';

type ValidationState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'valid'; response: CertificationValidationResponse }
  | { status: 'rejected'; result: CertificationValidation; webSearch: WebSearchInfo; title: string; vendor: string }
  | { status: 'error'; error: AiServiceError }
  /** The user chose to enter the details themselves after the AI check failed or was inconclusive. */
  | { status: 'manual' };

const NO_SEARCH: WebSearchInfo = { used: false, sources: [] };

/** Fields that stay locked until the AI confirms the certification is real (or the user overrides). */
const LOCKED_FIELDS = ['level', 'shortDescription', 'description', 'intendedFor'] as const;

@Component({
  selector: 'app-certification-form',
  imports: [ReactiveFormsModule, NgTemplateOutlet, AiErrorAlert, ConfirmDialog],
  template: `
    <form class="panel form" [formGroup]="form" (ngSubmit)="submit()" aria-labelledby="add-cert-heading">
      <h2 id="add-cert-heading">Add a certification</h2>
      <p class="muted form__intro">
        Enter the certification name and provider, then check it. The remaining fields unlock once the
        certification is confirmed as real.
      </p>

      <div class="form__row">
        <div class="field">
          <label for="cert-title">Certification name *</label>
          <input #titleInput id="cert-title" class="input" formControlName="title" autocomplete="off" />
          @if (showError('title')) { <span class="error">Certification name is required.</span> }
        </div>
        <div class="field">
          <label for="cert-vendor">Provider / issuing body *</label>
          <input id="cert-vendor" class="input" formControlName="vendor" autocomplete="off" />
          @if (showError('vendor')) { <span class="error">Provider is required.</span> }
        </div>
      </div>

      <div class="form__check">
        <button type="button" class="btn" [disabled]="!canCheck()" (click)="check()">
          @if (validation().status === 'checking') { Checking… } @else { Check certification validity }
        </button>
        @if (validation().status === 'valid') { <span class="chip chip--accent">✓ Verified</span> }
        @if (isManual()) { <span class="chip chip--warning">Unverified</span> }
      </div>

      <div aria-live="polite">
        @switch (validation().status) {
          @case ('checking') { <p class="muted form__status">Checking the certification with AI…</p> }
          @case ('valid') {
            <div class="alert alert--info">
              <p>
                Verified by {{ providerLabel() }}{{ webSearch().used ? ' using Google Search' : '' }}.
                The fields below are AI drafts: review them before saving.
              </p>
              @if (!webSearch().used) { <p>Checked without web search, so very new certifications may not be recognized.</p> }
              <ng-container [ngTemplateOutlet]="sourcesList" />
            </div>
          }
          @case ('rejected') {
            @if (rejected(); as r) {
              <div class="alert alert--warning">
                <p class="form__alert-title">{{ rejectionHeadline() }}</p>
                @if (r.result.reason) { <p>{{ r.result.reason }}</p> }
                <ng-container [ngTemplateOutlet]="sourcesList" />
                @if (r.result.suggestions.length) {
                  <p>Did you mean:</p>
                  <ul class="form__suggestions" role="list">
                    @for (s of r.result.suggestions; track s) {
                      <li><button type="button" class="btn btn--ghost btn--sm" (click)="useSuggestion(s)">{{ s }}</button></li>
                    }
                  </ul>
                }
              </div>
            }
          }
          @case ('manual') {
            <div class="alert alert--warning">
              <p class="form__alert-title">Entering details manually</p>
              <p>
                The AI didn't verify this certification. Write the details from the provider's official page;
                the entry will be marked “Unverified” in the catalog.
              </p>
            </div>
          }
        }
      </div>

      @if (checkError(); as err) {
        <app-ai-error-alert [error]="err">
          <button type="button" class="btn btn--ghost btn--sm" (click)="check()">Retry</button>
        </app-ai-error-alert>
      }

      @if (canOverride()) {
        <div class="form__override">
          <p class="muted">Sure it's real? You can add it without AI verification and write the details yourself.</p>
          <button type="button" class="btn btn--sm" (click)="confirmOverride.open()">Enter details manually</button>
        </div>
      }
      <app-confirm-dialog
        #confirmOverride
        title="Add without AI verification?"
        message="The AI couldn't confirm this certification. You'll write the details yourself, and the entry will be marked “Unverified” in the catalog."
        confirmLabel="Enter details manually"
        (confirmed)="enterManually()"
      />

      <ng-template #sourcesList>
        @if (webSearch().sources.length) {
          <p>Sources found by Google Search:</p>
          <ul class="form__sources">
            @for (source of webSearch().sources; track source.url) {
              <li>
                <a [href]="source.url" target="_blank" rel="noopener noreferrer">
                  {{ source.title }}<span class="visually-hidden"> (opens in a new tab)</span>
                </a>
              </li>
            }
          </ul>
        }
      </ng-template>

      <fieldset class="form__locked" [disabled]="!isUnlocked()">
        <legend class="visually-hidden">Certification details (unlocked after the validity check)</legend>

        <div class="field">
          <label for="cert-level">Level</label>
          <select id="cert-level" class="input" formControlName="level">
            @for (level of levels; track level) { <option [value]="level">{{ level }}</option> }
          </select>
        </div>

        <div class="field">
          <label for="cert-short">Short description *</label>
          <input #shortInput id="cert-short" class="input" formControlName="shortDescription" maxlength="160" />
          <span class="hint">Shown on the catalog panel. Max 160 characters.</span>
          @if (showError('shortDescription')) { <span class="error">Short description is required.</span> }
        </div>

        <div class="field">
          <label for="cert-desc">Full description *</label>
          <textarea id="cert-desc" class="input" formControlName="description" rows="4"></textarea>
          @if (showError('description')) { <span class="error">Description is required.</span> }
        </div>

        <div class="field">
          <label for="cert-audience">Intended for *</label>
          <textarea id="cert-audience" class="input" formControlName="intendedFor" rows="3"
            placeholder="One role per line, e.g.&#10;Cloud engineers&#10;Solutions architects"></textarea>
          <span class="hint">One audience per line (commas also work).</span>
          @if (showError('intendedFor')) { <span class="error">Add at least one audience.</span> }
        </div>
      </fieldset>

      <div class="form__actions">
        <button type="button" class="btn" (click)="cancelled.emit()">Cancel</button>
        <button type="submit" class="btn btn--primary" [disabled]="!isUnlocked()">Save certification</button>
      </div>
    </form>
  `,
  styles: `
    .form {
      display: grid;
      gap: var(--cs-space-4);
      border-top: 3px solid var(--cs-color-accent);
    }

    .form h2, .form__intro, .form__status { margin: 0; }

    .form__row {
      display: grid;
      gap: var(--cs-space-4);
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    }

    .form__check {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--cs-space-2);
    }

    .alert p { margin: 0 0 var(--cs-space-1); }
    .form__alert-title { font-weight: 600; }

    .form__suggestions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--cs-space-1);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .form__sources { margin: 0 0 var(--cs-space-1); padding-left: var(--cs-space-4); }

    .form__override {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--cs-space-2);

      p { margin: 0; font-size: var(--cs-text-sm); }
    }

    .form__locked {
      display: grid;
      gap: var(--cs-space-4);
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }

    .form__actions {
      display: flex;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: var(--cs-space-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CertificationForm implements AfterViewInit {
  readonly saved = output<NewCertification>();
  readonly cancelled = output<void>();

  protected readonly levels = CERTIFICATION_LEVELS;
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  private readonly shortInput = viewChild<ElementRef<HTMLInputElement>>('shortInput');
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CertificationValidationApi);
  private readonly injector = inject(Injector);
  private checkSubscription?: Subscription;

  protected readonly form = this.fb.group({
    title: ['', [Validators.required, Validators.maxLength(200)]],
    vendor: ['', [Validators.required, Validators.maxLength(100)]],
    level: this.fb.control<CertificationLevel>({ value: 'Associate', disabled: true }),
    shortDescription: [{ value: '', disabled: true }, [Validators.required, Validators.maxLength(160)]],
    description: [{ value: '', disabled: true }, [Validators.required, Validators.maxLength(4000)]],
    intendedFor: [{ value: '', disabled: true }, Validators.required],
  });

  protected readonly validation = signal<ValidationState>({ status: 'idle' });
  protected readonly isValidated = computed(() => this.validation().status === 'valid');
  protected readonly isManual = computed(() => this.validation().status === 'manual');
  /** Details are editable and saving is allowed: AI-verified, or a manual override. */
  protected readonly isUnlocked = computed(() => this.isValidated() || this.isManual());

  /**
   * Manual entry is offered only when the AI couldn't settle the question: every provider failed,
   * the verdict was "uncertain", or "not_found" came from model memory alone (no web search, so it
   * may simply predate the certification). A retired credential, or "not_found" backed by a web
   * search, stays blocked.
   */
  protected readonly canOverride = computed(() => {
    const state = this.validation();
    if (state.status === 'error') return true;
    if (state.status !== 'rejected') return false;
    const { verdict } = state.result;
    return verdict === 'uncertain' || (verdict === 'not_found' && !state.webSearch.used);
  });

  /** Whether the name and provider are filled in, tracked as a signal for the zoneless template. */
  private readonly identityFilled = toSignal(
    merge(this.form.controls.title.valueChanges, this.form.controls.vendor.valueChanges).pipe(
      map(() => this.hasIdentity()),
    ),
    { initialValue: false },
  );

  protected readonly canCheck = computed(() => {
    const status = this.validation().status;
    return this.identityFilled() && status !== 'checking' && status !== 'valid';
  });

  protected readonly providerLabel = computed(() => {
    const state = this.validation();
    return state.status === 'valid' ? providerLabel(state.response.provider) : '';
  });

  /** Google Search grounding for the last answered check (valid or rejected). */
  protected readonly webSearch = computed<WebSearchInfo>(() => {
    const state = this.validation();
    if (state.status === 'valid') return state.response.webSearch ?? NO_SEARCH;
    if (state.status === 'rejected') return state.webSearch;
    return NO_SEARCH;
  });

  protected readonly rejected = computed(() => {
    const state = this.validation();
    return state.status === 'rejected' ? state : null;
  });

  protected readonly rejectionHeadline = computed(() => {
    const r = this.rejected();
    if (!r) return '';
    const name = `“${r.title}” from ${r.vendor}`;
    switch (r.result.verdict) {
      case 'retired':
        return `${name} appears to be retired, so it can't be added.`;
      case 'uncertain':
        return `The AI couldn't confirm that ${name} is a real certification.`;
      default:
        return `${name} doesn't match a known certification.`;
    }
  });

  protected readonly checkError = computed(() => {
    const state = this.validation();
    return state.status === 'error' ? state.error : null;
  });

  constructor() {
    // Any edit to the name or provider invalidates an earlier check and locks the details again.
    merge(this.form.controls.title.valueChanges, this.form.controls.vendor.valueChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        // A manual entry isn't tied to a checked name, so editing the name keeps the user's text.
        const status = this.validation().status;
        if (status !== 'idle' && status !== 'manual') this.resetValidation();
      });
    inject(DestroyRef).onDestroy(() => this.checkSubscription?.unsubscribe());
  }

  ngAfterViewInit(): void {
    this.titleInput()?.nativeElement.focus();
  }

  protected showError(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || control.dirty);
  }

  protected check(): void {
    const { title, vendor } = this.form.controls;
    if (!this.hasIdentity()) {
      title.markAsTouched();
      vendor.markAsTouched();
      return;
    }

    this.checkSubscription?.unsubscribe();
    const request = { title: title.value.trim(), vendor: vendor.value.trim() };
    this.validation.set({ status: 'checking' });
    this.checkSubscription = this.api.validate(request).subscribe({
      next: (response) => {
        if (response.result.verdict === 'valid') {
          this.applyValidResult(response);
        } else {
          this.validation.set({
            status: 'rejected',
            result: response.result,
            webSearch: response.webSearch ?? NO_SEARCH,
            ...request,
          });
        }
      },
      error: (err: unknown) =>
        this.validation.set({ status: 'error', error: AiServiceError.from(err, 'The certification could not be checked.') }),
    });
  }

  /** Override after a failed or inconclusive check: unlock empty fields for the user to fill in. */
  protected enterManually(): void {
    if (!this.canOverride()) return;
    this.checkSubscription?.unsubscribe();
    for (const name of LOCKED_FIELDS) this.form.controls[name].enable({ emitEvent: false });
    this.validation.set({ status: 'manual' });
    afterNextRender(() => this.shortInput()?.nativeElement.focus(), { injector: this.injector });
  }

  protected useSuggestion(suggestion: string): void {
    this.form.controls.title.setValue(suggestion);
    this.check();
  }

  protected submit(): void {
    // Enter before the check runs the check instead of saving.
    if (!this.isUnlocked()) {
      if (this.validation().status !== 'checking') this.check();
      return;
    }

    const audiences = splitList(this.form.controls.intendedFor.value);
    if (audiences.length === 0) this.form.controls.intendedFor.setErrors({ required: true });

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    this.saved.emit({
      title: v.title.trim(),
      vendor: v.vendor.trim(),
      level: v.level,
      shortDescription: v.shortDescription.trim(),
      description: v.description.trim(),
      intendedFor: audiences,
      ...(this.isManual() ? { unverified: true } : {}),
    });
  }

  private hasIdentity(): boolean {
    const { title, vendor } = this.form.controls;
    return title.valid && vendor.valid && title.value.trim() !== '' && vendor.value.trim() !== '';
  }

  private applyValidResult(response: CertificationValidationResponse): void {
    const r = response.result;
    // emitEvent: false so adopting the official names doesn't count as an edit that invalidates the check.
    this.form.patchValue(
      {
        title: r.canonicalTitle,
        vendor: r.canonicalVendor,
        level: r.level,
        shortDescription: r.shortDescription,
        description: r.description,
        intendedFor: r.intendedFor.join('\n'),
      },
      { emitEvent: false },
    );
    for (const name of LOCKED_FIELDS) this.form.controls[name].enable({ emitEvent: false });
    this.validation.set({ status: 'valid', response });
    afterNextRender(() => this.shortInput()?.nativeElement.focus(), { injector: this.injector });
  }

  private resetValidation(): void {
    this.checkSubscription?.unsubscribe();
    this.checkSubscription = undefined;
    for (const name of LOCKED_FIELDS) {
      this.form.controls[name].reset(undefined, { emitEvent: false });
      this.form.controls[name].disable({ emitEvent: false });
    }
    this.validation.set({ status: 'idle' });
  }
}

function splitList(value: string): string[] {
  return value
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
