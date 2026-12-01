import { useEffect, useState } from 'react';
import type { DesktopOperations } from '../shared/application.js';

export function OutputFolderPanel({ operations, disabled }: { operations: DesktopOperations; disabled: boolean }) {
  const [folder, setFolder] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    void operations.getOutputFolder().then(result => {
      if (!active) return;
      if (result.ok) setFolder(result.value);
      else setError(result.error.message);
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : String(failure));
    });
    return () => { active = false; };
  }, [operations]);

  async function change(clear: boolean) {
    setSaving(true);
    setError('');
    try {
      if (clear) {
        const result = await operations.clearOutputFolder();
        if (result.ok) setFolder(result.value);
        else setError(result.error.message);
      } else {
        const result = await operations.chooseOutputFolder();
        if (result.ok) setFolder(result.value.folder);
        else setError(result.error.message);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setSaving(false); }
  }

  return <div className="settings-output-folder">
    <p>Start Forms PDF and annual portfolio ZIP save dialogs in this folder for every year.
      You can choose a different folder or filename for any export without changing this default.</p>
    <p role="status" aria-label="Default output folder" aria-live="polite" className="settings-output-path">
      {folder === undefined ? 'Loading default output folder…' : folder ?? 'No default output folder. Save dialogs use their usual defaults.'}
    </p>
    <div className="settings-update-actions">
      <button type="button" className="secondary" disabled={disabled || saving}
        onClick={() => void change(false)}>{saving ? 'Saving…' : 'Choose output folder'}</button>
      <button type="button" className="secondary" disabled={disabled || saving || !folder}
        onClick={() => void change(true)}>Use save dialog defaults</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <p className="muted">This does not move your local records or managed evidence, change the full backup destination,
      or modify previously exported files.</p>
  </div>;
}
