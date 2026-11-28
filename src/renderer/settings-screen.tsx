import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { DesktopOperations, UpdateState } from '../shared/application.js';
import './settings.css';

export type SettingsSection = 'updates' | 'backup';

function UpdatesPanel({ operations }: { operations: DesktopOperations }) {
  const [state, setState] = useState<UpdateState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = operations.onUpdateStateChanged(next => {
      if (active) {
        setState(next);
        setLoadError(null);
      }
    });
    void operations.getUpdateState().then(result => {
      if (!active) return;
      if (!result.ok) {
        setLoadError(result.error.message);
        return;
      }
      setState(result.value);
    }).catch(failure => {
      if (active) setLoadError(failure instanceof Error ? failure.message : String(failure));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [operations]);

  async function checkForUpdates() {
    if (!state || state.status === 'checking' || state.status === 'unavailable') return;
    const result = await operations.checkForUpdates();
    if (result.ok) {
      setState(result.value);
      return;
    }
    const current = await operations.getUpdateState();
    if (current.ok) setState(current.value);
    else setState(previous => previous ? { ...previous, status: 'error', message: result.error.message } : null);
  }

  const statusMessage = loadError
    ? `Update status is unavailable: ${loadError}`
    : state?.status === 'idle' ? 'Check for a newer stable release when you are ready.'
      : state?.status === 'checking' ? 'Checking for updates…'
        : state?.status === 'available' ? `Version ${state.candidateVersion} is available.`
          : state?.status === 'no-update' ? 'No newer stable version is available.'
            : state?.status === 'error' ? `Update check failed. ${state.message ?? 'Try again.'}`
              : state?.status === 'unavailable' ? state.message
                : 'Loading update status…';

  return <div className="settings-updates">
    <p className="settings-update-version">Current version: <strong>{state?.currentVersion ?? 'Loading…'}</strong></p>
    <div className="settings-update-actions">
      <button type="button" className="secondary"
        disabled={!state || state.status === 'checking' || state.status === 'unavailable'}
        onClick={() => void checkForUpdates()}>
        {state?.status === 'checking' ? 'Checking…' : 'Check for updates'}
      </button>
    </div>
    <p className="settings-update-status" role="status" aria-label="Update status" aria-live="polite">{statusMessage}</p>
  </div>;
}

export function SettingsScreen({ section, selectSection, disabled, operations, children }: {
  section: SettingsSection;
  selectSection: (section: SettingsSection) => void;
  disabled: boolean;
  operations: DesktopOperations;
  children: ReactNode;
}) {
  const sectionTitle = section === 'updates' ? 'Updates' : 'Backup & Restore';

  return <>
    <div className="page-heading"><h1>Settings</h1></div>
    <nav className="settings-navigation" aria-label="Settings sections">
      <button type="button" disabled={disabled} aria-current={section === 'updates' ? 'page' : undefined}
        onClick={() => selectSection('updates')}>Updates</button>
      <button type="button" disabled={disabled} aria-current={section === 'backup' ? 'page' : undefined}
        onClick={() => selectSection('backup')}>Backup &amp; Restore</button>
    </nav>
    <section className="settings-content" aria-labelledby="settings-section-title">
      <h2 id="settings-section-title">{sectionTitle}</h2>
      {section === 'updates'
        ? <UpdatesPanel operations={operations} />
        : children}
    </section>
  </>;
}
