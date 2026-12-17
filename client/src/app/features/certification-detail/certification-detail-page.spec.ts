import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Certification } from '../../core/models/certification';
import { TrackerStatus } from '../../core/models/tracker';
import { AuthApi } from '../../core/services/auth.api';
import { CertificationStore } from '../../core/services/certification.store';
import { TrackerStore } from '../../core/services/tracker.store';
import { Profile } from '../profile/profile';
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
  async function render(options: {
    signedIn: boolean;
    isCreator?: boolean;
    isSuperAdmin?: boolean;
    status?: TrackerStatus;
    trackerCount?: number | 'error';
    entry?: Partial<Certification>;
  }) {
    removed = [];
    forgotten = [];
    statusCalls = [];
    untracked = [];
    removeError = undefined;
    statuses = signal(new Map(options.status ? [[certification.id, options.status]] : []));
    const cert = { ...certification, ...options.entry };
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
            isSuperAdmin: signal(options.isSuperAdmin ?? false),
            isCreatedByCurrentUser: () => options.isCreator ?? false,
            loadCreated: () => {},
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

  describe('exam registration', () => {
    const panel = () => el.querySelector('section[aria-labelledby="registration-heading"]');

    it('links guests to the official exam page from a verified certification', async () => {
      await render({ signedIn: false });

      expect(panel()?.querySelector('a')).toMatchObject({
        href: 'https://learn.microsoft.com/en-us/credentials/certifications/azure-fundamentals/',
        target: '_blank',
        rel: 'noopener noreferrer',
      });
    });

    it('uses the issuer registration page when the exam has no curated link', async () => {
      await render({ signedIn: false, entry: { title: 'Power Platform Fundamentals' } });

      expect(panel()?.querySelector('a')?.href)
        .toBe('https://learn.microsoft.com/en-us/credentials/certifications/register-schedule-exam');
    });

    it('does not show registration for unverified exams from supported issuers', async () => {
      await render({ signedIn: false, entry: { unverified: true } });
      expect(panel()).toBeNull();
    });

    it('explains when a verified exam has no official link', async () => {
      await render({ signedIn: false, entry: { vendor: 'Other issuer' } });
      expect(panel()?.querySelector('a')).toBeNull();
      expect(panel()?.textContent).toContain('No official registration link');
    });
  });

  describe('delete', () => {
    const deleteButton = () => el.querySelector<HTMLButtonElement>('.detail-header__delete');

    it('hides delete for guests', async () => {
      await render({ signedIn: false });
      expect(el.textContent).toContain('Azure Fundamentals');
      expect(deleteButton()).toBeNull();
      expect(el.querySelector('.breadcrumb a')?.getAttribute('href')).toBe('/');
    });

    it('hides delete for a signed-in user who did not create the certification', async () => {
      await render({ signedIn: true });
      expect(deleteButton()).toBeNull();
    });

    it('offers delete to the creator and super-admin', async () => {
      await render({ signedIn: true, isCreator: true });
      expect(deleteButton()?.textContent?.trim()).toBe('Delete certification');
    });

    it('offers delete to the super-admin when they did not create the certification', async () => {
      await render({ signedIn: true, isSuperAdmin: true });
      expect(deleteButton()?.textContent?.trim()).toBe('Delete certification');
    });

    it('deletes after confirmation, forgets the tracker and returns to the catalog', async () => {
      await render({ signedIn: true, isCreator: true });
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      deleteButton()!.click();
      await settle();
      expect(removed).toEqual([]);
      expect(dialogText()).toContain('removed from the shared catalog for everyone');
      // Nobody saved it, so there's no progress warning.
      expect(dialogText()).not.toContain('saved it');

      dialogButton('Delete certification').click();
      await fixture.whenStable();
      expect(removed).toEqual(['azure-fundamentals-1']);
      expect(forgotten).toEqual(['azure-fundamentals-1']);
      expect(navigate).toHaveBeenCalledWith('/');
    });

    it.each([
      [1, '1 person has saved it; their progress (passed/failed status) will be removed too.'],
      [2, '2 people have saved it; their progress (passed/failed status) will be removed too.'],
    ])('warns that %i saved status(es) will be removed', async (count, warning) => {
      await render({ signedIn: true, isCreator: true, trackerCount: count });
      deleteButton()!.click();
      await settle();
      expect(dialogText()).toContain(warning);
    });

    it('shows the server message and stays on the page when the delete fails', async () => {
      await render({ signedIn: true, isCreator: true });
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

  describe('my progress (saved certificates)', () => {
    it('asks guests to sign in and offers no save controls', async () => {
      await render({ signedIn: false });
      expect(el.textContent).toContain('Sign in to save this certification');
      expect(button('Save this certification')).toBeUndefined();
      expect(el.querySelector('input[type="radio"]')).toBeNull();
    });

    it('saves an unsaved certification, then shows its status as in progress', async () => {
      await render({ signedIn: true });
      button('Save this certification')!.click();
      await fixture.whenStable();

      expect(statusCalls).toEqual([['azure-fundamentals-1', 'in_progress']]);
      expect(radio('in_progress').checked).toBe(true);
      expect(el.querySelector('[aria-live="polite"]')?.textContent).toContain('Saved this certification.');
    });

    it('saves a new status when a radio is chosen', async () => {
      await render({ signedIn: true, status: 'in_progress' });
      expect(el.querySelector('legend')?.textContent).toContain('Your status');

      radio('passed').click();
      await fixture.whenStable();
      expect(statusCalls).toEqual([['azure-fundamentals-1', 'passed']]);
      expect(radio('passed').checked).toBe(true);
    });

    it('removes from saved only after confirmation', async () => {
      await render({ signedIn: true, status: 'passed' });

      button('Remove from saved')!.click();
      await fixture.whenStable();
      expect(untracked).toEqual([]);

      dialogButton('Remove from saved').click();
      await fixture.whenStable();
      expect(untracked).toEqual(['azure-fundamentals-1']);
      expect(button('Save this certification')).toBeDefined();
    });
  });

  describe('profile tab return navigation', () => {
    function configureProfileRoutes() {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            { path: 'profile', component: Profile },
            { path: 'certifications/:id', component: CertificationDetailPage },
          ], withComponentInputBinding()),
          {
            provide: AuthApi,
            useValue: { currentUser: signal({ id: 1, name: 'Test', email: 'test@example.com' }) },
          },
          {
            provide: CertificationStore,
            useValue: {
              loading: signal(false),
              error: signal(''),
              signedIn: signal(true),
              isSuperAdmin: signal(false),
              certifications: signal([certification]),
              created: signal([certification]),
              isCreatedByCurrentUser: () => true,
              createdLoading: signal(false),
              createdError: signal(''),
              loadCreated: () => {},
              find: (id: string) => (id === certification.id ? certification : undefined),
            },
          },
          {
            provide: TrackerStore,
            useValue: {
              loading: signal(false),
              error: signal(''),
              trackers: signal([
                { certificationId: certification.id, status: 'passed', createdAt: '', updatedAt: '' },
              ]),
              statusOf: () => 'passed',
            },
          },
        ],
      });
    }

    it.each([
      ['created', '.created-card__link', 'Created Certificates', 'app-created-certificates', 'app-saved-certificates'],
      ['saved', '.saved-card a', 'Saved Certificates', 'app-saved-certificates', 'app-created-certificates'],
    ])('returns from details to the profile with the %s tab selected', async (tab, linkSelector, label, shown, hidden) => {
      configureProfileRoutes();
      const harness = await RouterTestingHarness.create(`/profile?tab=${tab}`);
      const cardLink = harness.routeNativeElement!.querySelector<HTMLAnchorElement>(linkSelector)!;
      expect(cardLink.getAttribute('href')).toBe(`/certifications/azure-fundamentals-1?from=${tab}`);

      await harness.navigateByUrl(cardLink.getAttribute('href')!, CertificationDetailPage);
      const backLink = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('.breadcrumb a')!;
      expect(backLink.textContent).toContain(label);
      expect(backLink.getAttribute('href')).toBe(`/profile?tab=${tab}`);

      await harness.navigateByUrl(backLink.getAttribute('href')!, Profile);
      expect(harness.routeNativeElement!.querySelector(shown)).not.toBeNull();
      expect(harness.routeNativeElement!.querySelector(hidden)).toBeNull();
    });
  });
});
