import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Certification } from '../../core/models/certification';
import { TrackerStatus } from '../../core/models/tracker';
import { CertificationStore } from '../../core/services/certification.store';
import { TrackerStore } from '../../core/services/tracker.store';
import { CertificationDetailPage } from './certification-detail-page';

const certification: Certification = {
  id: 'azure-fundamentals-1',
  title: 'Azure Fundamentals',
  vendor: 'Microsoft',
  level: 'Foundational',
  shortDescription: 'Cloud basics.',
  description: 'Covers cloud concepts.',
  intendedFor: ['Developers'],
  createdAt: '2026-12-07T00:00:00.000Z',
};

describe('CertificationDetailPage', () => {
  let fixture: ComponentFixture<CertificationDetailPage>;
  let el: HTMLElement;
  let removed: string[];
  let forgotten: string[];
  let statusCalls: Array<[string, TrackerStatus]>;
  let untracked: string[];
  let statuses: ReturnType<typeof signal<Map<string, TrackerStatus>>>;
  let removeError: Error | undefined;

  /** `trackerCount: 'error'` makes the count fetch fail (the store returns undefined). */
  async function render(options: { signedIn: boolean; status?: TrackerStatus; trackerCount?: number | 'error' }) {
    removed = [];
    forgotten = [];
    statusCalls = [];
    untracked = [];
    removeError = undefined;
    statuses = signal(new Map(options.status ? [[certification.id, options.status]] : []));
    const cert = certification;
    const trackerCount = options.trackerCount ?? 0;

    TestBed.configureTestingModule({
      imports: [CertificationDetailPage],
      providers: [
        provideRouter([]),
        {
          provide: CertificationStore,
          useValue: {
            loading: signal(false),
            error: signal(''),
            signedIn: signal(options.signedIn),
            find: (id: string) => (id === cert.id ? cert : undefined),
            trackerCount: async () => (trackerCount === 'error' ? undefined : trackerCount),
            remove: async (id: string) => {
              if (removeError) throw removeError;
              removed.push(id);
            },
          },
        },
        {
          provide: TrackerStore,
          useValue: {
            loading: signal(false),
            error: signal(''),
            statusOf: (id: string) => statuses().get(id),
            byCertificationId: computed(() => statuses()),
            track: async (id: string) => setStatus(id, 'in_progress'),
            setStatus: async (id: string, status: TrackerStatus) => setStatus(id, status),
            untrack: async (id: string) => {
              untracked.push(id);
              statuses.update((map) => new Map([...map].filter(([key]) => key !== id)));
            },
            forget: (id: string) => forgotten.push(id),
            reload: () => {},
          },
        },
      ],
    });
    fixture = TestBed.createComponent(CertificationDetailPage);
    fixture.componentRef.setInput('id', certification.id);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  function setStatus(id: string, status: TrackerStatus) {
    statusCalls.push([id, status]);
    statuses.update((map) => new Map(map).set(id, status));
  }

  const button = (label: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label);
  const dialogButton = (label: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('dialog button')].find((b) => b.textContent?.trim() === label)!;
  /** Lets the async tracker-count fetch finish and the dialog open. */
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const dialogText = () => el.querySelector('dialog')!.textContent!.replace(/\s+/g, ' ');
  const radio = (value: TrackerStatus) => el.querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!;

  describe('delete', () => {
    const deleteButton = () => el.querySelector<HTMLButtonElement>('.detail-header__delete');

    it('hides delete for guests', async () => {
      await render({ signedIn: false });
      expect(el.textContent).toContain('Azure Fundamentals');
      expect(deleteButton()).toBeNull();
    });

    it('offers delete to any signed-in user, whoever added the certification', async () => {
      await render({ signedIn: true });
      expect(deleteButton()?.textContent?.trim()).toBe('Delete certification');
    });

    it('deletes after confirmation, forgets the tracker and returns to the catalog', async () => {
      await render({ signedIn: true });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      deleteButton()!.click();
      await settle();
      expect(removed).toEqual([]);
      expect(dialogText()).toContain('removed from the shared catalog for everyone');
      // Nobody tracks it, so there's no progress warning.
      expect(dialogText()).not.toContain('track');

      dialogButton('Delete certification').click();
      await fixture.whenStable();
      expect(removed).toEqual(['azure-fundamentals-1']);
      expect(forgotten).toEqual(['azure-fundamentals-1']);
      expect(navigate).toHaveBeenCalledWith('/');
    });

    it.each([
      [1, '1 person tracks it; their progress (passed/failed status) will be removed too.'],
      [2, '2 people track it; their progress (passed/failed status) will be removed too.'],
    ])('warns that %i tracker(s) will be removed', async (count, warning) => {
      await render({ signedIn: true, trackerCount: count });
      deleteButton()!.click();
      await settle();
      expect(dialogText()).toContain(warning);
    });

    it('shows the server message and stays on the page when the delete fails', async () => {
      await render({ signedIn: true });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      removeError = new Error('Certification not found.');

      deleteButton()!.click();
      await settle();
      dialogButton('Delete certification').click();
      await fixture.whenStable();

      expect(el.querySelector('[role="alert"]')?.textContent).toContain('Certification not found.');
      expect(el.querySelector('h1')?.textContent).toContain('Azure Fundamentals');
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('my progress', () => {
    it('asks guests to sign in and offers no tracker controls', async () => {
      await render({ signedIn: false });
      expect(el.textContent).toContain('Sign in to track this certification');
      expect(button('Track this certification')).toBeUndefined();
      expect(el.querySelector('input[type="radio"]')).toBeNull();
    });

    it('tracks an untracked certification, then shows its status as in progress', async () => {
      await render({ signedIn: true });
      button('Track this certification')!.click();
      await fixture.whenStable();

      expect(statusCalls).toEqual([['azure-fundamentals-1', 'in_progress']]);
      expect(radio('in_progress').checked).toBe(true);
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Tracking this certification.');
    });

    it('saves a new status when a radio is chosen', async () => {
      await render({ signedIn: true, status: 'in_progress' });
      expect(el.querySelector('legend')?.textContent).toContain('Your status');

      radio('passed').click();
      await fixture.whenStable();
      expect(statusCalls).toEqual([['azure-fundamentals-1', 'passed']]);
      expect(radio('passed').checked).toBe(true);
    });

    it('stops tracking only after confirmation', async () => {
      await render({ signedIn: true, status: 'passed' });

      button('Stop tracking')!.click();
      await fixture.whenStable();
      expect(untracked).toEqual([]);

      dialogButton('Stop tracking').click();
      await fixture.whenStable();
      expect(untracked).toEqual(['azure-fundamentals-1']);
      expect(button('Track this certification')).toBeDefined();
    });
  });
});
