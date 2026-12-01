import type { YearPackage } from '../shared/application.js';
import { ANNUAL_STEPS } from '../shared/workflow.js';
import type { AnnualStep, AnnualWorkflow } from '../shared/workflow.js';
import { Dialog } from './assessment-screen.js';
import { formsExportWarnings } from '../shared/forms.js';
import { AnnualStepCard } from './annual-step-card.js';

export function AnnualWorkflowPanel({ workflow, busy, navigate, exportForms, exportPortfolio }: {
  workflow: AnnualWorkflow; busy: boolean;
  navigate: (step: AnnualStep) => void; exportForms: () => void;
  exportPortfolio: () => void;
}) {
  return <aside className="map-checklist" aria-label="Annual workflow">
    <h2>Annual progress</h2>
    <span className="package-status" role="status" aria-label="Annual package status">{workflow.status}</span>
    <ol className="annual-step-list" aria-label="Annual steps">{ANNUAL_STEPS.map(step =>
      <li className="annual-step" key={step}>
        <AnnualStepCard step={step} feedback={workflow.steps[step]} busy={busy} onOpen={() => navigate(step)} />
      </li>,
    )}</ol>
    <div className="annual-export-controls" aria-label="Annual exports">
      <button type="button" className="secondary" disabled={busy} onClick={exportForms}>Export Forms PDF</button>
      <button type="button" className="secondary" disabled={busy} onClick={exportPortfolio}>Export Complete Portfolio ZIP</button>
    </div>
  </aside>;
}

export function FormsExportDialog({ pkg, workflow, busy, exportForms, close }: {
  pkg: YearPackage; workflow: AnnualWorkflow; busy: boolean;
  exportForms: (draft: boolean) => void; close: () => void;
}) {
  const missing = formsExportWarnings(pkg, workflow);
  return <Dialog title="Export annual forms" onClose={() => { if (!busy) close(); }}>
    <p>Includes the review checklist, self-assessment (SAT), and development plan (PDP), with readable continuation pages for long answers.</p>
    <p>Evidence files are not included. Use Complete Portfolio ZIP to include them. This PDF is not a restorable full-app backup.</p>
    {missing.length > 0 && <section className="declaration-warning" aria-label="Draft export warning">
      <h3>Incomplete annual package</h3>
      <p>Export a draft with missing fields left blank. This does not verify College compliance.</p>
      <ul>{missing.map(item => <li key={item}>{item}</li>)}</ul>
    </section>}
    {busy && <p role="status">Exporting Forms PDF… Finish or cancel the destination dialog; wait for the complete write.</p>}
    <div className="goal-dialog-actions">
      <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
      <button type="button" disabled={busy} onClick={() => exportForms(missing.length > 0)}>
        {missing.length ? 'Export draft PDF' : 'Export PDF'}
      </button>
    </div>
  </Dialog>;
}
