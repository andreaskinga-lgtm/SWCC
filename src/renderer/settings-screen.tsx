import type { ReactNode } from 'react';
import './settings.css';

export type SettingsSection = 'updates' | 'backup';

export function SettingsScreen({ section, selectSection, disabled, children }: {
  section: SettingsSection;
  selectSection: (section: SettingsSection) => void;
  disabled: boolean;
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
        ? <p className="settings-update-note">Update controls will be available here in a future release.</p>
        : children}
    </section>
  </>;
}
