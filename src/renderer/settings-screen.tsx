import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { DesktopOperations, UpdateState } from '../shared/application.js';
import './settings.css';
import { OutputFolderPanel } from './output-folder-panel.js';

export type SettingsSection = 'updates' | 'backup' | 'output';

export function ReadyUpdateNotice({ version, restart, dismiss }: {
  version: string;
  restart: () => void;
  dismiss: () => void;
}) {
  return <aside className="update-ready-notice" role="status" aria-label="Update ready notice" aria-live="polite">
    <div>
      <h2>Update ready</h2>
      <p>Version {version} is ready to install.</p>
    </div>
    <div className="update-ready-notice-actions">
      <button type="button" onClick={restart}>Restart to update</button>
      <button type="button" className="text-button" aria-label="Dismiss update notice" onClick={dismiss}>Dismiss</button>
    </div>
  </aside>;
}

function UpdatesPanel({ operations }: { operations: DesktopOperations }) {
  const [state, setState] = useState<UpdateState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingPreference, setSavingPreference] = useState(false);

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

  async function downloadUpdate() {
    const result = await operations.downloadUpdate();
    if (result.ok) setState(result.value);
    else {
      const current = await operations.getUpdateState();
      if (current.ok) setState(current.value);
      else setLoadError(result.error.message);
    }
  }

  async function cancelDownload() {
    const result = await operations.cancelUpdateDownload();
    if (result.ok) setState(result.value);
    else setLoadError(result.error.message);
  }

  async function setAutomaticUpdates(enabled: boolean) {
    setSavingPreference(true);
    const result = await operations.setAutomaticUpdates(enabled);
    if (result.ok) {
      setState(result.value);
      setLoadError(null);
    } else {
      const current = await operations.getUpdateState();
      if (current.ok) setState(current.value);
      setLoadError(result.error.message);
    }
    setSavingPreference(false);
  }

  async function restartToUpdate() {
    const result = await operations.restartToUpdate();
    if (!result.ok) setLoadError(result.error.message);
  }

  const statusMessage = loadError
    ? `Update status is unavailable: ${loadError}`
    : state?.status === 'idle' ? 'Check for a newer stable release when you are ready.'
      : state?.status === 'checking' ? 'Checking for updates…'
        : state?.status === 'available' ? state.message ?? `Version ${state.candidateVersion} is available.`
          : state?.status === 'downloading' ? `Downloading version ${state.candidateVersion}… ${Math.round(state.progress?.percent ?? 0)}%`
            : state?.status === 'ready' ? state.message ?? `Version ${state.candidateVersion} is ready. It will not install when you close or reopen SWCC.`
              : state?.status === 'installing' ? 'Restarting to update…'
              : state?.status === 'no-update' ? 'No newer stable version is available.'
                : state?.status === 'error' ? `Update ${state.failure === 'cache' ? 'cache' : state.failure === 'download' ? 'download' : 'check'} failed. ${state.message ?? 'Try again.'}`
                  : state?.status === 'unavailable' ? state.message
                    : 'Loading update status…';

  return <div className="settings-updates">
    <p className="settings-update-version">Current version: <strong>{state?.currentVersion ?? 'Loading…'}</strong></p>
    <label className="settings-auto-updates">
      <input type="checkbox" aria-label="Automatically check for and download updates"
        checked={state?.automaticUpdatesEnabled ?? true}
        disabled={!state || state.status === 'unavailable' || savingPreference}
        onChange={event => void setAutomaticUpdates(event.currentTarget.checked)} />
      <span>Automatically check for and download updates</span>
    </label>
    <div className="settings-update-actions">
      <button type="button" className="secondary"
        disabled={!state || state.status === 'checking' || state.status === 'downloading' || state.status === 'ready' || state.status === 'installing' || state.status === 'unavailable'}
        onClick={() => void checkForUpdates()}>
        {state?.status === 'checking' ? 'Checking…' : 'Check for updates'}
      </button>
      {(state?.status === 'available' || (state?.status === 'error' && state.failure === 'download')) &&
        <button type="button" className="secondary" onClick={() => void downloadUpdate()}>
          {state.status === 'error' ? 'Retry download' : 'Download update'}
        </button>}
      {state?.status === 'downloading' &&
        <button type="button" className="secondary" onClick={() => void cancelDownload()}>Cancel download</button>}
      {state?.status === 'ready' &&
        <button type="button" onClick={() => void restartToUpdate()}>Restart to update</button>}
      {state?.installerUrl &&
        <button type="button" className="secondary" onClick={() => void operations.openUpdateInstaller().then(result => {
          if (!result.ok) setLoadError(result.error.message);
        })}>Open matching release installer</button>}
    </div>
    {state?.status === 'downloading' && <progress aria-label="Update download" max={100} value={state.progress?.percent ?? 0} />}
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
  const sectionTitle = section === 'updates' ? 'Updates' : section === 'output' ? 'Output folder' : 'Backup & Restore';

  return <>
    <div className="page-heading"><h1>Settings</h1></div>
    <nav className="settings-navigation" aria-label="Settings sections">
      <button type="button" disabled={disabled} aria-current={section === 'updates' ? 'page' : undefined}
        onClick={() => selectSection('updates')}>Updates</button>
      <button type="button" disabled={disabled} aria-current={section === 'backup' ? 'page' : undefined}
        onClick={() => selectSection('backup')}>Backup &amp; Restore</button>
      <button type="button" disabled={disabled} aria-current={section === 'output' ? 'page' : undefined}
        onClick={() => selectSection('output')}>Output folder</button>
    </nav>
    <section className="settings-content" aria-labelledby="settings-section-title">
      <h2 id="settings-section-title">{sectionTitle}</h2>
      {section === 'updates'
        ? <UpdatesPanel operations={operations} />
        : section === 'output' ? <OutputFolderPanel operations={operations} disabled={disabled} /> : children}
    </section>
  </>;
}
