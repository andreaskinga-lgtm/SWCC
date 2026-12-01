import type { YearPackage } from './application.js';
import { ANNUAL_STEPS } from './workflow.js';
import type { AnnualWorkflow } from './workflow.js';

export interface ExportForms {
  packageId: string;
  confirmDraft?: true;
}
export type FormsExportOutcome =
  | { cancelled: true }
  | { cancelled: false; fileName: string; pageCount: number };

export function formsExportWarnings(_pkg: YearPackage, workflow: AnnualWorkflow): string[] {
  return ANNUAL_STEPS.flatMap(step => workflow.steps[step].missing);
}
