import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { AiServiceError } from '../../core/models/ai-error';
import { NewCertification } from '../../core/models/certification';
import {
  CertificationValidation,
  CertificationValidationRequest,
  CertificationValidationResponse,
} from '../../core/models/certification-validation';
import { CertificationValidationApi } from '../../core/services/certification-validation.api';
import { CertificationForm } from './certification-form';

const validResult = (overrides: Partial<CertificationValidation> = {}): CertificationValidation => ({
  verdict: 'valid',
  reason: 'Real certification.',
  canonicalTitle: 'Microsoft Certified: Azure Fundamentals',
  canonicalVendor: 'Microsoft',
  level: 'Foundational',
  shortDescription: 'Foundational cloud knowledge.',
  description: 'Covers cloud concepts and core Azure services.',
  intendedFor: ['Developers new to cloud', 'Business stakeholders'],
  suggestions: [],
  ...overrides,
});

const response = (
  result: CertificationValidation,
  webSearch: CertificationValidationResponse['webSearch'] = { used: false, sources: [] },
): CertificationValidationResponse => ({
  result,
  webSearch,
  provider: 'github-copilot',
  model: null,
  checkedAt: '2026-12-07T00:00:00.000Z',
});

describe('CertificationForm', () => {
  let fixture: ComponentFixture<CertificationForm>;
  let el: HTMLElement;
  let pending: Subject<CertificationValidationResponse>;
  let requests: CertificationValidationRequest[];

  beforeEach(async () => {
    requests = [];
    TestBed.configureTestingModule({
      imports: [CertificationForm],
      providers: [
        {
          provide: CertificationValidationApi,
          useValue: {
            validate: (request: CertificationValidationRequest) => {
              requests.push(request);
              pending = new Subject();
              return pending.asObservable();
            },
          },
        },
      ],
    });
    fixture = TestBed.createComponent(CertificationForm);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const input = (id: string) => el.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`#${id}`)!;
  const button = (label: RegExp) =>
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => label.test(b.textContent ?? ''))!;
  const checkButton = () => button(/Check certification validity|Checking/);
  const saveButton = () => button(/Save certification/);
  const lockedIds = ['cert-level', 'cert-short', 'cert-desc', 'cert-audience'];

  async function type(id: string, value: string) {
    const field = input(id);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function fillIdentity() {
    await type('cert-title', 'azure fundamentals');
    await type('cert-vendor', 'Microsoft');
  }

  async function resolveCheck(result: CertificationValidation, webSearch?: CertificationValidationResponse['webSearch']) {
    checkButton().click();
    await fixture.whenStable();
    pending.next(response(result, webSearch));
    pending.complete();
    await fixture.whenStable();
  }

  it('locks every detail field and Save until the certification is validated', () => {
    for (const id of lockedIds) expect(input(id).disabled).toBe(true);
    expect(saveButton().disabled).toBe(true);
  });

  it('enables the check button only when the name and provider are filled in', async () => {
    expect(checkButton().disabled).toBe(true);
    await type('cert-title', 'Azure Fundamentals');
    expect(checkButton().disabled).toBe(true);
    await type('cert-vendor', 'Microsoft');
    expect(checkButton().disabled).toBe(false);
  });

  it('sends the trimmed name and provider and shows a checking state', async () => {
    await type('cert-title', '  azure fundamentals ');
    await type('cert-vendor', ' Microsoft ');
    checkButton().click();
    await fixture.whenStable();

    expect(requests).toEqual([{ title: 'azure fundamentals', vendor: 'Microsoft' }]);
    expect(checkButton().disabled).toBe(true);
    expect(el.textContent).toContain('Checking the certification with AI');
  });

  it('unlocks the fields and prefills the official names and AI drafts when valid', async () => {
    await fillIdentity();
    await resolveCheck(validResult());

    for (const id of lockedIds) expect(input(id).disabled).toBe(false);
    expect(input('cert-title').value).toBe('Microsoft Certified: Azure Fundamentals');
    expect(input('cert-level').value).toBe('Foundational');
    expect(input('cert-short').value).toBe('Foundational cloud knowledge.');
    expect(input('cert-audience').value).toBe('Developers new to cloud\nBusiness stakeholders');
    expect(saveButton().disabled).toBe(false);
    expect(el.textContent).toContain('Verified by GitHub Copilot');
  });

  it('says when Google Search was used and links the sources it found', async () => {
    await fillIdentity();
    await resolveCheck(validResult(), {
      used: true,
      sources: [{ title: 'Official certification page', url: 'https://example.com/cert' }],
    });

    expect(el.textContent).toContain('using Google Search');
    expect(el.textContent).not.toContain('Checked without web search');
    const link = el.querySelector<HTMLAnchorElement>('.form__sources a')!;
    expect(link.href).toBe('https://example.com/cert');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.textContent).toContain('Official certification page');
  });

  it('warns about very new certifications when no web search was used', async () => {
    await fillIdentity();
    await resolveCheck(validResult());
    expect(el.textContent).toContain('Checked without web search');
    expect(el.querySelector('.form__sources')).toBeNull();
  });

  it('emits the edited values on save after validation', async () => {
    const saved: NewCertification[] = [];
    fixture.componentInstance.saved.subscribe((value) => saved.push(value));
    await fillIdentity();
    await resolveCheck(validResult());
    await type('cert-short', 'Edited short text.');

    saveButton().click();
    await fixture.whenStable();

    expect(saved).toEqual([
      {
        title: 'Microsoft Certified: Azure Fundamentals',
        vendor: 'Microsoft',
        level: 'Foundational',
        shortDescription: 'Edited short text.',
        description: 'Covers cloud concepts and core Azure services.',
        intendedFor: ['Developers new to cloud', 'Business stakeholders'],
      },
    ]);
  });

  it('locks the fields again and clears the drafts when the name changes after validation', async () => {
    await fillIdentity();
    await resolveCheck(validResult());
    await type('cert-title', 'Something else');

    for (const id of lockedIds) expect(input(id).disabled).toBe(true);
    expect(input('cert-short').value).toBe('');
    expect(saveButton().disabled).toBe(true);
    expect(checkButton().disabled).toBe(false);
  });

  it('keeps the fields locked and shows the reason and suggestions when not found', async () => {
    await fillIdentity();
    await resolveCheck(
      validResult({
        verdict: 'not_found',
        reason: 'No such credential.',
        canonicalTitle: '',
        shortDescription: '',
        description: '',
        intendedFor: [],
        suggestions: ['Microsoft Certified: Azure Fundamentals'],
      }),
    );

    for (const id of lockedIds) expect(input(id).disabled).toBe(true);
    expect(saveButton().disabled).toBe(true);
    expect(el.textContent).toContain('No such credential.');

    button(/^Microsoft Certified: Azure Fundamentals$/).click();
    await fixture.whenStable();
    expect(requests.at(-1)).toEqual({ title: 'Microsoft Certified: Azure Fundamentals', vendor: 'Microsoft' });
  });

  it('keeps the fields locked and offers a retry when the check fails', async () => {
    await fillIdentity();
    checkButton().click();
    await fixture.whenStable();
    pending.error(new Error('The AI providers are unavailable right now.'));
    await fixture.whenStable();

    for (const id of lockedIds) expect(input(id).disabled).toBe(true);
    expect(el.textContent).toContain('The AI providers are unavailable right now.');

    button(/Retry/).click();
    await fixture.whenStable();
    expect(requests).toHaveLength(2);
  });

  it('says whether a failed check was a service problem or an answer problem, per provider', async () => {
    await fillIdentity();
    checkButton().click();
    await fixture.whenStable();
    pending.error(
      new AiServiceError("mixed", "One AI service was unavailable and another gave an answer that couldn't be used.", [
        { provider: 'GitHub Copilot', category: 'api', message: 'The AI service took too long to respond.' },
        { provider: 'Gemini', category: 'result', message: 'The AI returned an answer in an unexpected format.' },
      ]),
    );
    await fixture.whenStable();

    const alert = el.querySelector('app-ai-error-alert')!;
    expect(alert.textContent).toContain('AI service and answer problems');
    expect(alert.textContent).toMatch(/GitHub Copilot\s*Service\s*The AI service took too long/);
    expect(alert.textContent).toMatch(/Gemini\s*Answer\s*The AI returned an answer in an unexpected format/);
    for (const id of lockedIds) expect(input(id).disabled).toBe(true);
  });

  it('runs the check instead of saving when the form is submitted before validation', async () => {
    const saved: NewCertification[] = [];
    fixture.componentInstance.saved.subscribe((value) => saved.push(value));
    await fillIdentity();

    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(requests).toHaveLength(1);
    expect(saved).toEqual([]);
  });

  describe('manual override', () => {
    const rejected = (verdict: CertificationValidation['verdict']) =>
      validResult({ verdict, reason: 'Not confirmed.', canonicalTitle: '', shortDescription: '', description: '', intendedFor: [] });
    const overrideButton = () => el.querySelector<HTMLButtonElement>('.form__override button');
    const confirmOverride = () =>
      [...el.querySelectorAll<HTMLButtonElement>('dialog button')].find((b) => /Enter details manually/.test(b.textContent ?? ''))!;

    async function failCheck() {
      checkButton().click();
      await fixture.whenStable();
      pending.error(new Error('The AI providers are unavailable right now.'));
      await fixture.whenStable();
    }

    it('is not offered before a check or after a valid one', async () => {
      expect(overrideButton()).toBeNull();
      await fillIdentity();
      await resolveCheck(validResult());
      expect(overrideButton()).toBeNull();
    });

    it('is offered when every provider failed, for uncertain verdicts, and for not_found without web search', async () => {
      await fillIdentity();
      await failCheck();
      expect(overrideButton()).not.toBeNull();

      await resolveCheck(rejected('uncertain'));
      expect(overrideButton()).not.toBeNull();

      await resolveCheck(rejected('not_found'));
      expect(overrideButton()).not.toBeNull();
    });

    it('is not offered for retired credentials or not_found backed by a web search', async () => {
      await fillIdentity();
      await resolveCheck(rejected('retired'));
      expect(overrideButton()).toBeNull();

      await resolveCheck(rejected('not_found'), { used: true, sources: [] });
      expect(overrideButton()).toBeNull();
    });

    it('unlocks empty fields only after confirmation, and saves the entry as unverified', async () => {
      const saved: NewCertification[] = [];
      fixture.componentInstance.saved.subscribe((value) => saved.push(value));
      await fillIdentity();
      await failCheck();

      overrideButton()!.click();
      await fixture.whenStable();
      for (const id of lockedIds) expect(input(id).disabled).toBe(true);

      confirmOverride().click();
      await fixture.whenStable();
      for (const id of lockedIds) expect(input(id).disabled).toBe(false);
      expect(input('cert-short').value).toBe('');
      expect(el.textContent).toContain('Unverified');
      expect(overrideButton()).toBeNull();

      // Editing the name keeps the manual entry (nothing ties it to a checked name).
      await type('cert-title', 'Claude Certified Architect');
      await type('cert-short', 'Designs Claude solutions.');
      await type('cert-desc', 'Architecture for Claude-based systems.');
      await type('cert-audience', 'Solutions architects');
      expect(input('cert-short').disabled).toBe(false);

      saveButton().click();
      await fixture.whenStable();
      expect(saved).toEqual([
        {
          title: 'Claude Certified Architect',
          vendor: 'Microsoft',
          level: 'Associate',
          shortDescription: 'Designs Claude solutions.',
          description: 'Architecture for Claude-based systems.',
          intendedFor: ['Solutions architects'],
          unverified: true,
        },
      ]);
    });
  });
});
