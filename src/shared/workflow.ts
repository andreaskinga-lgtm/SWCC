import type { YearPackage } from './application.js';
import { evaluateAssessmentReadiness } from './assessment.js';
import { evaluatePlanReadiness } from './plan.js';
import { reviewReadiness } from './review.js';
import type { ReviewProgress } from './review.js';

export const ANNUAL_STEPS = ['review', 'assessment', 'plan'] as const;
export type AnnualStep = typeof ANNUAL_STEPS[number];
export type PackageStatus = 'Draft' | 'In Progress' | 'Complete';
export interface StepCompletion {
  completedRevision: number | null;
  completedAt: string | null;
}
export interface StepFeedback {
  ready: boolean;
  missing: string[];
  relevantRevision: number;
  status: 'Draft' | 'In Progress' | 'Completed';
}
export interface AnnualWorkflow {
  packageId: string;
  status: PackageStatus;
  steps: Record<AnnualStep, StepFeedback>;
}
export interface RecordDeclaration {
  packageId: string;
  date: string;
  expectedRevision: number;
  confirmIncomplete?: true;
}
export function relevantRevision(pkg: YearPackage, step: AnnualStep): number {
  return pkg[`${step}Revision`];
}
export function evaluateWorkflow(
  pkg: YearPackage,
  review: ReviewProgress,
  today?: string,
  readableEvidenceActivityIds: ReadonlySet<string> = new Set(),
): AnnualWorkflow {
  const checks = {
    review: reviewReadiness(review),
    assessment: evaluateAssessmentReadiness(pkg),
    plan: evaluatePlanReadiness(pkg, today, readableEvidenceActivityIds),
  };
  const progress = {
    review: review.visitedPages.length > 0 || Boolean(review.resourcesLaunchedAt) || pkg.reviewRevision > 0,
    assessment: pkg.assessmentRevision > 0,
    plan: pkg.planRevision > 0,
  };
  const feedback = (step: AnnualStep): StepFeedback => ({
    ...checks[step], relevantRevision: relevantRevision(pkg, step),
    status: checks[step].ready ? 'Completed' : progress[step] ? 'In Progress' : 'Draft',
  });
  const status = ANNUAL_STEPS.every(step => checks[step].ready) ? 'Complete'
    : pkg.contentRevision > 0 || Object.values(progress).some(Boolean) || pkg.declarationDate ? 'In Progress' : 'Draft';
  return { packageId: pkg.id, status,
    steps: { review: feedback('review'), assessment: feedback('assessment'), plan: feedback('plan') } };
}
