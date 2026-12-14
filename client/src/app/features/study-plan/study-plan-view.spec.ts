import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import type { StudyPlanResponse } from '../../core/models/study-plan';
import { StudyPlanView } from './study-plan-view';

it('renders linked materials as external links and keeps other recommendations as text', () => {
  const fixture = TestBed.createComponent(StudyPlanView);
  fixture.componentRef.setInput('response', {
    provider: 'github-copilot',
    model: null,
    generatedAt: '2026-01-01T00:00:00Z',
    plan: {
      summary: '', totalWeeks: 1, hoursPerWeek: 3, weeks: [], prerequisites: [], examTips: [],
      resources: [
        { title: 'Official guide', type: 'official-docs', note: 'Start here.', url: 'https://example.org/guide' },
        { title: 'Book', type: 'book', note: 'Read chapter one.' },
      ],
    },
  } satisfies StudyPlanResponse);
  fixture.detectChanges();

  const view: HTMLElement = fixture.nativeElement;
  const links = view.querySelectorAll('.resources a');
  expect(links).toHaveLength(1);
  expect(links[0]).toMatchObject({ href: 'https://example.org/guide', target: '_blank', rel: 'noopener noreferrer' });
  expect(view.querySelector('.resources strong')?.textContent).toBe('Book');
});
