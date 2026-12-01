import { expect, test } from 'vitest';
import { evaluatePlanReadiness } from '../src/shared/plan.js';
import type { Activity, YearPackage } from '../src/shared/application.js';

test('learning plan requirements depend on linked activity content, not status or completion dates', () => {
  const pkg = {
    planDate: '2024-06-15',
    goals: [{ id: 'goal-1', ref: 'G1', title: 'Supervision' }, { id: 'goal-2', ref: 'G2', title: 'Practice' }],
    activities: [{
      id: 'activity-1', ref: 'A1', title: 'Shared consultation', goalIds: ['goal-1', 'goal-2'],
      applicationToPractice: 'I changed my approach.', evidenceDescription: 'Notes at https://example.org/notes',
    }, {
      id: 'activity-2', ref: 'A2', title: '', goalIds: [], applicationToPractice: '', evidenceDescription: '',
    }],
  } as Pick<YearPackage, 'planDate' | 'goals' | 'activities'>;
  expect(evaluatePlanReadiness(pkg)).toEqual({ ready: true, missing: [] });
  pkg.activities[0].title = ' ';
  expect(evaluatePlanReadiness(pkg).missing).toEqual(['A1 needs a learning activity/experience title.']);
  pkg.activities[0].title = 'Shared consultation';
  pkg.activities[0].applicationToPractice = ' \n ';
  expect(evaluatePlanReadiness(pkg).missing).toEqual(['A1 needs an application-to-practice reflection.']);
  pkg.activities[0].applicationToPractice = 'Applied learning';
  pkg.activities[0].evidenceDescription = ' ';
  expect(evaluatePlanReadiness(pkg).missing).toEqual(['A1 needs evidence notes or a readable evidence file.']);
  expect(evaluatePlanReadiness(pkg, undefined, new Set(['activity-1']))).toEqual({ ready: true, missing: [] });
  pkg.activities = [] as Activity[];
  expect(evaluatePlanReadiness(pkg).missing).toEqual(['G1 needs a linked activity.', 'G2 needs a linked activity.']);
  pkg.planDate = '2024-02-30';
  expect(evaluatePlanReadiness(pkg).missing).toContain('Enter a valid plan date.');
  pkg.goals = [];
  expect(evaluatePlanReadiness(pkg).missing).toContain('Add at least one learning goal.');
});
