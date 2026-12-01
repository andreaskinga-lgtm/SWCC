import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopOperations, Result, UpdateState } from '../shared/application.js';
import type { WindowOperations, WindowState } from '../shared/window-chrome.js';

async function invoke<T>(channel: string, input?: unknown, failureMessage = 'The desktop connection failed. Keep your edits in this window and retry saving. Do not quit until Saved appears.'): Promise<Result<T>> {
  try { return await ipcRenderer.invoke(channel, input) as Result<T>; }
  catch {
    return { ok: false, error: { code: 'IPC', message: failureMessage } };
  }
}
const operations: DesktopOperations = {
  getOutputFolder: () => invoke('swcc:get-output-folder'),
  chooseOutputFolder: () => invoke('swcc:choose-output-folder'),
  clearOutputFolder: () => invoke('swcc:clear-output-folder'),
  replaceFullDataset: input => invoke('swcc:replace-full-dataset', input),
  exportPortfolio: input => invoke('swcc:export-portfolio', input),
  getPortfolioProgress: () => invoke('swcc:get-portfolio-progress'),
  cancelPortfolioExport: () => invoke('swcc:cancel-portfolio-export'),
  inspectFullBackup: () => invoke('swcc:inspect-full-backup'),
  getRestoreProgress: () => invoke('swcc:get-restore-progress'),
  cancelRestorePreview: () => invoke('swcc:cancel-restore-preview'),
  exportForms: input => invoke('swcc:export-forms', input),
  createFullBackup: () => invoke('swcc:create-full-backup'),
  getBackupProgress: () => invoke('swcc:get-backup-progress'),
  cancelFullBackup: () => invoke('swcc:cancel-full-backup'),
  getWorkflow: id => invoke('swcc:get-workflow', id),
  completeStep: input => invoke('swcc:complete-step', input),
  recordDeclaration: input => invoke('swcc:record-declaration', input),
  getState: () => invoke('swcc:get-state'),
  getUpdateState: () => invoke('swcc:get-update-state', undefined, 'The desktop connection failed. Restart SWCC to check for updates.'),
  setAutomaticUpdates: enabled => invoke('swcc:set-automatic-updates', enabled, 'The desktop connection failed. Restart SWCC before changing automatic updates.'),
  checkForUpdates: () => invoke('swcc:check-for-updates', undefined, 'The desktop connection failed. Restart SWCC before retrying the update check.'),
  downloadUpdate: () => invoke('swcc:download-update', undefined, 'The desktop connection failed. Restart SWCC before retrying the update download.'),
  cancelUpdateDownload: () => invoke('swcc:cancel-update-download', undefined, 'The desktop connection failed. Restart SWCC before retrying cancellation.'),
  dismissUpdateNotice: () => invoke('swcc:dismiss-update-notice'),
  restartToUpdate: () => invoke('swcc:restart-to-update'),
  openUpdateInstaller: () => invoke('swcc:open-update-installer'),
  onUpdateStateChanged: handler => {
    const listener = (_event: Electron.IpcRendererEvent, state: UpdateState) => handler(state);
    ipcRenderer.on('swcc:update-state-changed', listener);
    return () => ipcRenderer.removeListener('swcc:update-state-changed', listener);
  },
  createYear: year => invoke('swcc:create-year', year),
  openYear: id => invoke('swcc:open-year', id),
  saveDraft: input => invoke('swcc:save-draft', input),
  createGoal: input => invoke('swcc:create-goal', input),
  updateGoal: input => invoke('swcc:update-goal', input),
  deleteGoal: input => invoke('swcc:delete-goal', input),
  createActivity: input => invoke('swcc:create-activity', input),
  updateActivity: input => invoke('swcc:update-activity', input),
  deleteActivity: input => invoke('swcc:delete-activity', input),
  deleteYear: input => invoke('swcc:delete-year', input),
  getPlanReadiness: id => invoke('swcc:get-plan-readiness', id),
  openEvidenceLink: input => invoke('swcc:open-evidence-link', input),
  getEvidence: id => invoke('swcc:get-evidence', id),
  importEvidence: input => invoke('swcc:import-evidence', input),
  replaceEvidence: input => invoke('swcc:replace-evidence', input),
  removeEvidence: input => invoke('swcc:remove-evidence', input),
  previewEvidence: input => invoke('swcc:preview-evidence', input),
  openEvidence: input => invoke('swcc:open-evidence', input),
  acknowledgeStorage: () => invoke('swcc:acknowledge-storage'),
  getReview: id => invoke('swcc:get-review', id),
  saveReviewPosition: position => invoke('swcc:save-review-position', position),
  recordReviewVisits: input => invoke('swcc:record-review-visits', input),
  resetReviewSection: input => invoke('swcc:reset-review-section', input),
  launchReviewResources: id => invoke('swcc:launch-review-resources', id),
  resetReviewResources: id => invoke('swcc:reset-review-resources', id),
  getReviewDocument: () => invoke('swcc:get-review-document'),
  getReaderActive: () => invoke('swcc:reader-active'),
  onReaderActiveChanged: handler => {
    const listener = (_event: Electron.IpcRendererEvent, active: boolean) => handler(active);
    ipcRenderer.on('swcc:reader-active-changed', listener);
    return () => ipcRenderer.removeListener('swcc:reader-active-changed', listener);
  },
  completeClose: input => invoke('swcc:complete-close', input),
  onCloseRequested: handler => {
    const listener = (_event: Electron.IpcRendererEvent, reason: 'quit' | 'update') => handler(reason);
    ipcRenderer.on('swcc:close-requested', listener);
    return () => ipcRenderer.removeListener('swcc:close-requested', listener);
  },
};
contextBridge.exposeInMainWorld('swcc', operations);

const windowOperations: WindowOperations = {
  platform: process.platform,
  getState: () => invoke('swcc-window:get-state'),
  minimize: () => invoke('swcc-window:minimize'),
  toggleMaximize: () => invoke('swcc-window:toggle-maximize'),
  close: () => invoke('swcc-window:close'),
  onStateChanged: handler => {
    const listener = (_event: Electron.IpcRendererEvent, state: WindowState) => handler(state);
    ipcRenderer.on('swcc-window:state-changed', listener);
    return () => ipcRenderer.removeListener('swcc-window:state-changed', listener);
  },
};
contextBridge.exposeInMainWorld('swccWindow', windowOperations);
