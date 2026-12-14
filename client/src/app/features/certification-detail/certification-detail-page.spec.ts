import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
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

describe('CertificationDetailPage delete', () => {
  let fixture: ComponentFixture<CertificationDetailPage>;
  let el: HTMLElement;
  let removed: string[];
  let signedIn: ReturnType<typeof signal<boolean>>;

  async function render(isSignedIn: boolean) {
    removed = [];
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
            find: (id: string) => (id === certification.id ? certification : undefined),
            remove: async (id: string) => void removed.push(id),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(CertificationDetailPage);
    fixture.componentRef.setInput('id', certification.id);
    el = fixture.nativeElement;
    await fixture.whenStable();
  }

  const deleteButton = () => el.querySelector<HTMLButtonElement>('.detail-header__delete');
  const confirmButton = () =>
    [...el.querySelectorAll<HTMLButtonElement>('dialog button')].find((b) => b.textContent?.trim() === 'Delete certification')!;

  it('hides delete for guests', async () => {
    await render(false);
    expect(el.textContent).toContain('Azure Fundamentals');
    expect(deleteButton()).toBeNull();
    expect(el.querySelector('.breadcrumb a')?.getAttribute('href')).toBe('/');
  });

  describe('Created Certificates return navigation', () => {
    it('returns from details to the profile with the Created Certificates tab selected', async () => {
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
              isUnsaved: () => false,
              find: (id: string) => id === certification.id ? certification : undefined,
            },
          },
        ],
      });
      const harness = await RouterTestingHarness.create('/profile?tab=created');
      const cardLink = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('.created-card__link')!;
      expect(cardLink.getAttribute('href')).toBe('/certifications/azure-fundamentals-1?from=created');

      await harness.navigateByUrl(cardLink.getAttribute('href')!, CertificationDetailPage);
      const backLink = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('.breadcrumb a')!;
      expect(backLink.textContent).toContain('Created Certificates');
      expect(backLink.getAttribute('href')).toBe('/profile?tab=created');

      await harness.navigateByUrl(backLink.getAttribute('href')!, Profile);
      expect(harness.routeNativeElement!.querySelector('app-created-certificates')).not.toBeNull();
      expect(harness.routeNativeElement!.querySelector('app-saved-certificates')).toBeNull();
    });
  });

  it('deletes after confirmation and returns to the catalog', async () => {
    await render(true);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    deleteButton()!.click();
    await fixture.whenStable();
    expect(removed).toEqual([]);

    confirmButton().click();
    await fixture.whenStable();
    expect(removed).toEqual(['azure-fundamentals-1']);
    expect(navigate).toHaveBeenCalledWith('/');
  });
});
