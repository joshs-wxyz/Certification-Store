import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ConfirmDialog } from './confirm-dialog';

describe('ConfirmDialog', () => {
  let fixture: ComponentFixture<ConfirmDialog>;
  let dialog: HTMLDialogElement;
  let events: string[];

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [ConfirmDialog] });
    fixture = TestBed.createComponent(ConfirmDialog);
    fixture.componentRef.setInput('message', 'This removes the item.');
    events = [];
    fixture.componentInstance.confirmed.subscribe(() => events.push('confirmed'));
    fixture.componentInstance.cancelled.subscribe(() => events.push('cancelled'));
    await fixture.whenStable();
    dialog = fixture.nativeElement.querySelector('dialog');
  });

  it('is closed until opened, and is labelled by its title and message', () => {
    expect(dialog.open).toBe(false);
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('Are you sure?');
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe('This removes the item.');
  });

  it('puts the safe choice (Cancel) first with autofocus', () => {
    fixture.componentInstance.open();
    const [first] = dialog.querySelectorAll('button');
    expect(first.textContent?.trim()).toBe('Cancel');
    expect(first.hasAttribute('autofocus')).toBe(true);
  });

  it('treats Escape as cancel', () => {
    fixture.componentInstance.open();
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(events).toEqual(['cancelled']);
    expect(dialog.open).toBe(false);
  });

  it('treats a backdrop click as cancel, but not a click inside the content', () => {
    fixture.componentInstance.open();
    dialog.querySelector('p')!.click();
    expect(events).toEqual([]);
    expect(dialog.open).toBe(true);

    dialog.click();
    expect(events).toEqual(['cancelled']);
  });
});
