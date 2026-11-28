import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import type { WindowOperations, WindowState } from '../shared/window-chrome.js';
import { useActionFeedback } from './action-feedback.js';
import './desktop-window.css';

export function DesktopWindow({ operations, children }: {
  operations: WindowOperations; children: ReactNode;
}) {
  const [state, setState] = useState<WindowState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { showFeedback } = useActionFeedback();
  const supported = operations.platform === 'darwin' || operations.platform === 'win32';

  useEffect(() => {
    let active = true;
    let stateChanged = false;
    const unsubscribe = operations.onStateChanged(next => {
      if (!active) return;
      stateChanged = true;
      setState(next);
    });
    void operations.getState().then(result => {
      if (!active) return;
      if (!result.ok) {
        showFeedback({
          title: 'Window controls unavailable', message: result.error.message, kind: 'error',
          action: { label: 'Retry', onClick: () => setAttempt(value => value + 1) },
        });
      } else if (!stateChanged) setState(result.value);
    });
    return () => { active = false; unsubscribe(); };
  }, [operations, showFeedback, attempt]);

  async function run(action: 'minimize' | 'toggleMaximize' | 'close') {
    const result = await operations[action]();
    if (!result.ok) {
      showFeedback({ title: 'Window control failed', message: result.error.message, kind: 'error' });
    } else if (result.value !== null) setState(result.value);
  }

  return <div className={supported ? 'desktop-window' : undefined} data-platform={operations.platform}>
    {operations.platform === 'darwin' && <div className="window-sidebar-drag" aria-hidden="true" />}
    {children}
    {operations.platform === 'win32' && <div className="window-controls" role="group" aria-label="Window controls">
      <button type="button" aria-label="Minimize window" title="Minimize" disabled={!state}
        onClick={() => { void run('minimize'); }}><Minus size={12} strokeWidth={1} aria-hidden="true" /></button>
      <button type="button" aria-label={state?.maximized ? 'Restore window' : 'Maximize window'}
        title={state?.maximized ? 'Restore' : 'Maximize'} disabled={!state}
        onClick={() => { void run('toggleMaximize'); }}>
        {state?.maximized ? <Copy size={10} strokeWidth={1} aria-hidden="true" /> : <Square size={10} strokeWidth={1} aria-hidden="true" />}
      </button>
      <button type="button" className="window-control-close" aria-label="Close window" title="Close" disabled={!state}
        onClick={() => { void run('close'); }}><X size={14} strokeWidth={1} aria-hidden="true" /></button>
    </div>}
  </div>;
}
