import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Certification } from '../../core/models/certification';
import { CertificationStore } from '../../core/services/certification.store';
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
