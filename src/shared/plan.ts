import { validDate } from './application.js';
import type { YearPackage } from './application.js';

export interface PlanReadiness {
  ready: boolean;
  missing: string[];
}

export function evaluatePlanReadiness(
  pkg: Pick<YearPackage, 'planDate' | 'goals' | 'activities'>,
  _today?: string,
  readableEvidenceActivityIds: ReadonlySet<string> = new Set(),
): PlanReadiness {
  const missing: string[] = [];
  if (!validDate(pkg.planDate)) missing.push('Enter a valid plan date.');
  if (!pkg.goals.some(goal => goal.title.trim())) missing.push('Add at least one learning goal.');
  for (const goal of pkg.goals) {
    if (!pkg.activities.some(activity => activity.goalIds.includes(goal.id)))
      missing.push(`${goal.ref} needs a linked activity.`);
  }
  for (const activity of pkg.activities.filter(activity => activity.goalIds.length > 0)) {
    if (!activity.title.trim()) missing.push(`${activity.ref} needs a learning activity/experience title.`);
    if (!activity.evidenceDescription.trim() && !readableEvidenceActivityIds.has(activity.id))
      missing.push(`${activity.ref} needs evidence notes or a readable evidence file.`);
    if (!activity.applicationToPractice.trim()) missing.push(`${activity.ref} needs an application-to-practice reflection.`);
  }
  return { ready: missing.length === 0, missing };
}
