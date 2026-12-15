import { ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';

let nextId = 0;

/**
 * "Are you sure?" modal built on the native <dialog>: focus is trapped while open, Escape and a
 * backdrop click cancel, and focus returns to the element that opened it. Call `open()` to show it.
 */
@Component({
  selector: 'app-confirm-dialog',
  template: `
    <dialog
      #dialog
      class="confirm"
      role="alertdialog"
      [attr.aria-labelledby]="titleId"
      [attr.aria-describedby]="messageId"
      (cancel)="onEscape($event)"
      (click)="onBackdropClick($event)"
    >
      <div class="confirm__body">
      <h2 class="confirm__title" [id]="titleId">{{ title() }}</h2>
      <p class="confirm__message" [id]="messageId">{{ message() }}</p>
      <div class="confirm__actions">
        <button type="button" class="btn" autofocus (click)="close(false)">{{ cancelLabel() }}</button>
        <button type="button" class="btn btn--danger" (click)="close(true)">{{ confirmLabel() }}</button>
      </div>
      </div>
    </dialog>
  `,
  styles: `
    .confirm {
      width: min(28rem, calc(100vw - 2 * var(--cs-space-4)));
      padding: 0;
      border: 1px solid var(--cs-color-border);
      border-top: 3px solid var(--cs-color-error);
      border-radius: var(--cs-radius-lg);
      background: var(--cs-color-surface);
      color: var(--cs-color-text);
      box-shadow: var(--cs-shadow-3);
    }

    .confirm__body { padding: var(--cs-space-5); }
    .confirm::backdrop { background: var(--cs-color-backdrop); }
    .confirm__title { margin: 0 0 var(--cs-space-2); font-size: var(--cs-text-lg); }
    .confirm__message { margin: 0 0 var(--cs-space-5); color: var(--cs-color-text-muted); }

    .confirm__actions {
      display: flex;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: var(--cs-space-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialog {
  readonly title = input('Are you sure?');
  readonly message = input.required<string>();
  readonly confirmLabel = input('Delete');
  readonly cancelLabel = input('Cancel');

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  protected readonly titleId = `confirm-title-${++nextId}`;
  protected readonly messageId = `confirm-message-${nextId}`;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.open) return;
    // showModal is missing in some test DOMs; fall back to a plain open dialog there.
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  protected close(confirmed: boolean): void {
    const dialog = this.dialog().nativeElement;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    if (confirmed) this.confirmed.emit();
    else this.cancelled.emit();
  }

  /** Escape key: close through the same path so `cancelled` is emitted. */
  protected onEscape(event: Event): void {
    event.preventDefault();
    this.close(false);
  }

  /** A click on the dialog element itself (not its content) is a click on the backdrop. */
  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close(false);
  }
}
