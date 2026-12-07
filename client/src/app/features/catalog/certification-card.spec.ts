import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Certification } from '../../core/models/certification';
import { CertificationCard } from './certification-card';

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

describe('CertificationCard', () => {
  it('links to the details page and offers no delete control (delete lives on the details page)', async () => {
    TestBed.configureTestingModule({ imports: [CertificationCard], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(CertificationCard);
    fixture.componentRef.setInput('certification', certification);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('a')!.getAttribute('href')).toBe('/certifications/azure-fundamentals-1');
    expect(el.textContent).toContain('Azure Fundamentals');
    expect(el.querySelector('button')).toBeNull();
    expect(el.querySelector('dialog')).toBeNull();
  });
});

describe('CertificationCard unverified badge', () => {
  it('marks manually added certifications as unverified', async () => {
    TestBed.configureTestingModule({ imports: [CertificationCard], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(CertificationCard);
    fixture.componentRef.setInput('certification', { ...certification, unverified: true });
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.chip--warning')?.textContent).toContain('Unverified');
  });

  it('shows no badge on AI-verified certifications', async () => {
    TestBed.configureTestingModule({ imports: [CertificationCard], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(CertificationCard);
    fixture.componentRef.setInput('certification', certification);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.chip--warning')).toBeNull();
  });
});
