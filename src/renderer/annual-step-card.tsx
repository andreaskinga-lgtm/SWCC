import { Check, ChevronRight, CircleAlert } from 'lucide-react';
import { ANNUAL_STEPS } from '../shared/workflow.js';
import type { AnnualStep, StepFeedback } from '../shared/workflow.js';

const labels = { review: 'Standards Review', assessment: 'Self-assessment', plan: 'Development plan' };

export function AnnualStepCard({ step, feedback, busy, onOpen }: {
  step: AnnualStep; feedback: Pick<StepFeedback, 'ready' | 'missing'>;
  busy?: boolean; onOpen?: () => void;
}) {
  const number = ANNUAL_STEPS.indexOf(step) + 1;
  const id = `annual-step-${step}`;
  const StatusIcon = feedback.ready ? Check : CircleAlert;
  const Title = onOpen ? 'strong' : 'h2';
  const attributes = {
    className: `annual-step-card${onOpen ? '' : ' readiness-panel'}`,
    'aria-labelledby': id,
    'aria-describedby': `${id}-status ${id}-detail${feedback.missing.length ? ` ${id}-missing` : ''}`,
  };
  const content = <>
    <span className="annual-step-top"><span>Step {number}</span>
      <span className={`annual-step-status ${feedback.ready ? 'ready' : ''}`} id={`${id}-status`}
        role="status" aria-label={`Step ${number} readiness`}>
        <StatusIcon size={15} aria-hidden="true" />{feedback.ready ? 'Complete' : 'Incomplete'}
      </span>
    </span>
    <Title className="annual-step-title" id={id}
      aria-label={onOpen ? undefined : `Step ${number}: ${labels[step]}`}>{labels[step]}</Title>
    <span className="annual-step-detail" id={`${id}-detail`}>{feedback.missing.length
      ? `${feedback.missing.length} missing ${feedback.missing.length === 1 ? 'requirement' : 'requirements'}`
      : 'All requirements met'}</span>
    {feedback.missing.length ? <span className="annual-step-missing" id={`${id}-missing`}
      role="list" aria-label={`Step ${number} missing items`}>
      {feedback.missing.map(item => <span role="listitem" key={item}>{item}</span>)}
    </span> : null}
  </>;
  return onOpen
    ? <button type="button" {...attributes} disabled={busy} onClick={onOpen}>
      {content}<span className="annual-step-action">Open section<ChevronRight size={17} aria-hidden="true" /></span>
    </button>
    : <section {...attributes}>{content}</section>;
}
