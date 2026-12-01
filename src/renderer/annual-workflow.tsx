import { useState } from 'react';
import { Check, ChevronRight, CircleAlert } from 'lucide-react';
import type { YearPackage } from '../shared/application.js';
import { dateWarning } from '../shared/application.js';
import { ANNUAL_STEPS } from '../shared/workflow.js';
import type { AnnualStep, AnnualWorkflow } from '../shared/workflow.js';
import { Dialog } from './assessment-screen.js';
import { formsExportWarnings } from '../shared/forms.js';
import { useActionFeedback } from './action-feedback.js';

const labels = { review: 'Standards Review', assessment: 'Self-assessment', plan: 'Development plan' };
export function AnnualWorkflowPanel({ pkg, workflow, busy, navigate, declare, exportForms, exportPortfolio }: {
  pkg: YearPackage; workflow: AnnualWorkflow; busy: boolean;
  navigate: (step: AnnualStep) => void; declare: () => void; exportForms: () => void;
  exportPortfolio: () => void;
}) {
  return <aside className="map-checklist" aria-label="Annual workflow">
    <h2>Annual progress</h2>
    <span className="package-status" role="status" aria-label="Annual package status">{workflow.status}</span>
    <ol className="annual-step-list" aria-label="Annual steps">{ANNUAL_STEPS.map((step, index) => {
      const feedback = workflow.steps[step];
      const StatusIcon = feedback.ready ? Check : CircleAlert;
      return <li className="annual-step" key={step}>
        <button type="button" className="annual-step-card" disabled={busy} onClick={() => navigate(step)}
          aria-labelledby={`annual-step-${step}`}
          aria-describedby={`annual-step-${step}-status annual-step-${step}-detail${feedback.missing.length ? ` annual-step-${step}-missing` : ''}`}>
          <span className="annual-step-top"><span>Step {index + 1}</span>
            <span className={`annual-step-status ${feedback.ready ? 'ready' : ''}`} id={`annual-step-${step}-status`}
              role="status" aria-label={`Step ${index + 1} readiness`}>
              <StatusIcon size={15} aria-hidden="true" />{feedback.ready ? 'Complete' : 'Incomplete'}
            </span>
          </span>
          <strong className="annual-step-title" id={`annual-step-${step}`}>{labels[step]}</strong>
          <span className="annual-step-detail" id={`annual-step-${step}-detail`}>{feedback.missing.length
            ? `${feedback.missing.length} missing ${feedback.missing.length === 1 ? 'requirement' : 'requirements'}`
            : 'All requirements met'}</span>
          {feedback.missing.length ? <span className="annual-step-missing" id={`annual-step-${step}-missing`}
            role="list" aria-label={`Step ${index + 1} missing items`}>
            {feedback.missing.map(item => <span role="listitem" key={item}>{item}</span>)}
          </span> : null}
          <span className="annual-step-action">Open section<ChevronRight size={17} aria-hidden="true" /></span>
        </button>
      </li>;
    })}</ol>
    <section className="declaration-card"><h3>External renewal declaration</h3>
      <p>Recording a date does not complete these steps. SWCC does not submit or verify renewal declarations.</p>
      <p>{pkg.declarationDate ? `Submission date recorded: ${pkg.declarationDate}` : 'Record the actual date after submitting through the College’s renewal process.'}</p>
      {pkg.declarationRecordedAt && <small>Recorded in SWCC (UTC): <time dateTime={pkg.declarationRecordedAt}>{pkg.declarationRecordedAt}</time></small>}
      <button className="text-button" disabled={busy} onClick={declare}>{pkg.declarationDate ? 'Edit recorded date' : 'Record submission date'}</button>
    </section>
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

export function DeclarationDialog({ pkg, incomplete, busy, save, close }: {
  pkg: YearPackage; incomplete: boolean; busy: boolean;
  save: (date: string, warned: boolean) => Promise<void>; close: () => void;
}) {
  const { showFeedback } = useActionFeedback();
  const [date, setDate] = useState(pkg.declarationDate ?? '');
  const warning = dateWarning(date, pkg.year);
  async function submit() {
    try { await save(date, incomplete); }
    catch (failure) {
      showFeedback({
        title: 'Could not record external submission date',
        message: failure instanceof Error ? failure.message : String(failure),
        kind: 'error',
      });
    }
  }
  return <Dialog title="Record external submission date" onClose={() => { if (!busy) close(); }}>
    <p>Enter the date you submitted through the College’s renewal process. SWCC does not submit or verify renewal declarations.</p>
    {incomplete && <p className="declaration-warning" role="alert">Your application steps are incomplete. Recording a submission date does not complete them.</p>}
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <label className="field"><span>Actual external submission date</span><input autoFocus type="date" required
        value={date} disabled={busy} onChange={event => setDate(event.target.value)} /></label>
      {warning && <p className="warning">{warning}</p>}
      {pkg.declarationRecordedAt && <p>Previously recorded in SWCC (UTC): {pkg.declarationRecordedAt}</p>}
      <div className="goal-dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" disabled={busy}>Record submission date</button></div>
    </form>
  </Dialog>;
}
