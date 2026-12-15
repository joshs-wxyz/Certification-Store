import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Certification } from '../../core/models/certification';
import { AuthApi } from '../../core/services/auth.api';
import { CertificationStore } from '../../core/services/certification.store';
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

describe('CertificationDetailPage bookmarks', () => {
  let fixture: ComponentFixture<CertificationDetailPage>;
  let el: HTMLElement;
  const setSaved = vi.fn<(id: string, saved: boolean) => Promise<void>>();
  let signedIn: ReturnType<typeof signal<boolean>>;

  async function render(isSignedIn: boolean) {
    const currentCertification = signal<Certification>({ ...certification });
    setSaved.mockReset();
    setSaved.mockImplementation(async (_id, saved) => {
      currentCertification.update((current) => ({ ...current, saved }));
    });
    signedIn = signal(isSignedIn);
    TestBed.configureTestingModule({
      imports: [CertificationDetailPage],
      providers: [
        provideRouter([]),
        {
          provide: CertificationStore,
          useValue: {
            loading: signal(false),
            accountError: signal(''),
            signedIn,
            find: (id: string) => (id === certification.id ? currentCertification() : undefined),
            isSaved: () => currentCertification().saved === true,
            setSaved,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(CertificationDetailPage);
    fixture.componentRef.setInput('id', certification.id);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  const saveButton = () => el.querySelector<HTMLButtonElement>('.detail-header__save');

  it('hides the bookmark control for guests', async () => {
    await render(false);
    expect(el.textContent).toContain('Azure Fundamentals');
    expect(saveButton()).toBeNull();
    expect(el.querySelector('.breadcrumb a')?.getAttribute('href')).toBe('/');
  });

  describe('Profile return navigation', () => {
    it.each(['created', 'saved'])('returns from details to the profile with the %s tab selected', async (tab) => {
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
              accountError: signal(''),
              signedIn: signal(true),
              certifications: signal([certification]),
              savedCertifications: signal([{ ...certification, saved: true }]),
              isUnsaved: () => false,
              isSaved: () => false,
              find: (id: string) => id === certification.id ? certification : undefined,
            },
          },
        ],
      });
      const harness = await RouterTestingHarness.create(`/profile?tab=${tab}`);
      const cardLink = harness.routeNativeElement!.querySelector<HTMLAnchorElement>(`.${tab}-card__link`)!;
      expect(cardLink.getAttribute('href')).toBe(`/certifications/azure-fundamentals-1?from=${tab}`);

      await harness.navigateByUrl(cardLink.getAttribute('href')!, CertificationDetailPage);
      const backLink = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('.breadcrumb a')!;
      expect(backLink.textContent).toContain(tab === 'created' ? 'Created Certificates' : 'Saved Certificates');
      expect(backLink.getAttribute('href')).toBe(`/profile?tab=${tab}`);

      await harness.navigateByUrl(backLink.getAttribute('href')!, Profile);
      expect(harness.routeNativeElement!.querySelector(`app-${tab}-certificates`)).not.toBeNull();
      expect(harness.routeNativeElement!.querySelector(
        tab === 'created' ? 'app-saved-certificates' : 'app-created-certificates',
      )).toBeNull();
    });
  });

  it('toggles saved status and the bookmark icon without showing a delete dialog', async () => {
    await render(true);
    expect(saveButton()?.getAttribute('aria-pressed')).toBe('false');
    expect(saveButton()?.querySelector('svg')?.getAttribute('fill')).toBe('none');
    saveButton()!.click();
    await fixture.whenStable();
    expect(setSaved).toHaveBeenLastCalledWith(certification.id, true);
    expect(saveButton()?.getAttribute('aria-pressed')).toBe('true');
    expect(saveButton()?.querySelector('svg')?.getAttribute('fill')).toBe('currentColor');

    saveButton()!.click();
    await fixture.whenStable();
    expect(setSaved).toHaveBeenLastCalledWith(certification.id, false);
    expect(saveButton()?.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('dialog')).toBeNull();
    expect(el.textContent).toContain(certification.title);
  });

  it('keeps the previous saved state and allows retry when saving fails', async () => {
    await render(true);
    setSaved.mockRejectedValueOnce(new Error('Could not update the bookmark.'));
    saveButton()!.click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Could not update the bookmark.');
    expect(saveButton()?.getAttribute('aria-pressed')).toBe('false');
    expect(saveButton()?.disabled).toBe(false);

    saveButton()!.click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(saveButton()?.getAttribute('aria-pressed')).toBe('true');
  });
});
