import { app, BrowserWindow, dialog, ipcMain, nativeImage, powerMonitor, shell } from 'electron';
import electronUpdater from 'electron-updater';
import { join, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { openApplication } from './data/application.js';
import { SUPPORTED_EVIDENCE_EXTENSIONS } from './data/evidence.js';
import { SOURCE_DOCUMENTS } from '../shared/application.js';
import type { ApplicationOperations, Result } from '../shared/application.js';
import { storageLayout } from './data/storage.js';
import { installWindowChrome } from './window-chrome.js';
import { createUpdateCoordinator } from './updates.js';
import type { UpdateClock, UpdateCoordinator, UpdateProvider } from './updates.js';

const { autoUpdater } = electronUpdater;
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.allowPrerelease = false;
autoUpdater.allowDowngrade = false;
if (app.isPackaged && process.platform === 'win32') app.setAppUserModelId('org.swcc.desktop');

// This name is an upgrade contract, independent of the npm package/executable.
const customRoot = app.commandLine.getSwitchValue('user-data-dir');
const storageRoot = customRoot || join(app.getPath('appData'), 'SWCC');
let startupFailure: unknown;
try {
  if (customRoot && !isAbsolute(customRoot)) throw new Error('--user-data-dir must be an absolute path.');
  app.setPath('userData', storageRoot);
  const paths = storageLayout(storageRoot);
  mkdirSync(paths.runtime, { recursive: true });
  app.setPath('sessionData', paths.runtime);
  app.setPath('logs', join(paths.runtime, 'logs'));
} catch (error) { startupFailure = error; }

let window: BrowserWindow | null = null;
let application: ReturnType<typeof openApplication> | null = null;
let updateCoordinator: UpdateCoordinator | null = null;
let approvedClose = false;
let closeRequested = false;
let closeReason: 'quit' | 'update' = 'quit';
let closeCompleting = false;
let exportingForms: Promise<Result<unknown>> | null = null;

async function loadUpdateProvider(): Promise<{ updater: UpdateProvider; available: boolean; clock?: UpdateClock }> {
  if (app.isPackaged) return { updater: autoUpdater, available: true };
  const testModulePath = process.env.SWCC_TEST_UPDATER_MODULE;
  if (!testModulePath) return { updater: autoUpdater, available: false };
  const testModule = await import(pathToFileURL(testModulePath).href) as {
    autoUpdater?: UpdateProvider;
    default?: { autoUpdater?: UpdateProvider };
    clock?: UpdateClock;
  };
  const updater = testModule.autoUpdater ?? testModule.default?.autoUpdater;
  if (!updater) throw new Error('The controlled updater module does not export an updater.');
  return { updater, available: true, clock: testModule.clock };
}

function requestClose(reason: 'quit' | 'update' = 'quit') {
  closeRequested = true;
  closeReason = reason;
  if (window && !window.webContents.isDestroyed()) {
    window.webContents.send('swcc:close-requested', reason);
    window.show();
    window.focus();
  }
}
if (startupFailure) {
  app.whenReady().then(() => {
    dialog.showErrorBox('SWCC storage is unavailable', `Cannot use ${storageRoot}: ${String(startupFailure)}\nExisting records have not been replaced. Check folder permissions and available disk space.`);
    app.quit();
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { window?.show(); window?.focus(); });
  app.on('before-quit', event => {
    if (!approvedClose && window) { event.preventDefault(); requestClose(); }
  });
  app.on('window-all-closed', () => {
    application?.close();
    application = null;
    app.quit();
  });
  app.whenReady().then(async () => {
    try {
      const { updater, available, clock } = await loadUpdateProvider();
      const installationPath = app.isPackaged
        ? process.platform === 'darwin' ? join(process.execPath, '../../..') : process.execPath
        : undefined;
      updateCoordinator = createUpdateCoordinator(
        updater, app.getVersion(), available, join(storageRoot, 'updates'), clock, installationPath,
      );
      app.once('will-quit', () => updateCoordinator?.stopAutomaticUpdates());
      await updateCoordinator.initialize();
      const directory = fileURLToPath(new URL('.', import.meta.url));
      application = openApplication(storageRoot, {}, {
        openExternal: url => shell.openExternal(url),
        readDocument: () => readFileSync(app.isPackaged
          ? join(process.resourcesPath, 'sources', 'ethics-2018.pdf')
          : join(directory, '../../resources/sources/Code-of-Ethics-and-Standards-of-Practice-September-7-2018.pdf')),
      }, {
        chooseFile: async selection => {
          const options = {
            title: `Add evidence to ${selection.activityRef}`,
            properties: ['openFile'] as ['openFile'],
            filters: [{ name: 'Supported evidence', extensions: [...SUPPORTED_EVIDENCE_EXTENSIONS] }],
          };
          const result = window
            ? await dialog.showOpenDialog(window, options)
            : await dialog.showOpenDialog(options);
          return result.canceled ? null : result.filePaths[0] ?? null;
        },
        openPath: path => shell.openPath(path),
      }, {
        chooseDestination: async selection => {
          const options = { title: 'Export Forms PDF', defaultPath: selection.defaultPath ?? selection.defaultName,
            filters: [{ name: 'PDF document', extensions: ['pdf'] }] };
          const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
          return result.canceled ? null : result.filePath ?? null;
        },
        readTemplate: () => readFileSync(app.isPackaged
          ? join(process.resourcesPath, 'templates', 'annual-forms.pdf') : join(directory, '../../resources/templates/annual-forms.pdf')),
        readFont: () => readFileSync(app.isPackaged
          ? join(process.resourcesPath, 'fonts', 'NotoSans-Regular.ttf') : join(directory, '../../resources/fonts/NotoSans-Regular.ttf')),
      }, {
        chooseDestination: async suggestedName => {
          const options = {
            title: 'Back up all years', defaultPath: suggestedName,
            filters: [{ name: 'SWCC full backup ZIP', extensions: ['zip'] }],
          };
          const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
          if (result.canceled || !result.filePath) return null;
          return result.filePath.endsWith('.swcc-backup.zip') ? result.filePath : `${result.filePath}.swcc-backup.zip`;
        },
      }, {
        chooseArchive: async () => {
          const options = {
            title: 'Preview a full-app backup', properties: ['openFile'] as ['openFile'],
            filters: [{ name: 'Full backup ZIP', extensions: ['zip'] }, { name: 'All files', extensions: ['*'] }],
          };
          const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
          return result.canceled ? null : result.filePaths[0] ?? null;
        },
      }, {
        chooseDestination: async (suggestedName, defaultPath) => {
          const options = { title: 'Export Complete Portfolio ZIP', defaultPath: defaultPath ?? suggestedName,
            filters: [{ name: 'Annual portfolio ZIP (not a full backup)', extensions: ['zip'] }] };
          const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
          if (result.canceled || !result.filePath) return null;
          return /\.zip$/i.test(result.filePath) ? result.filePath : `${result.filePath}.zip`;
        },
      }, {
        chooseFolder: async current => {
          const options: Electron.OpenDialogOptions = {
            title: 'Choose default output folder', defaultPath: current ?? undefined,
            properties: ['openDirectory', 'createDirectory'],
          };
          const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
          return result.canceled ? null : result.filePaths[0] ?? null;
        },
        confirmUnavailable: async (folder, reason) => {
          const options: Electron.MessageBoxOptions = {
            type: 'warning', message: 'Default output folder unavailable',
            detail: `"${folder}" cannot be used: ${reason}\n\nChoose another destination for this export, or cancel. Your saved default will not change. To change it, use Settings → Output folder.`,
            buttons: ['Choose another destination', 'Cancel'], defaultId: 0, cancelId: 1,
          };
          const result = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
          return result.response === 0;
        },
      });
      if (app.isPackaged) {
        for (const document of SOURCE_DOCUMENTS) {
          if (!existsSync(join(process.resourcesPath, 'sources', document.file))) throw new Error(`Bundled source document ${document.file} is missing. Reinstall SWCC; your dataset has not been replaced.`);
        }
        if (!existsSync(join(process.resourcesPath, 'templates', 'annual-forms.pdf')))
          throw new Error('Bundled export template annual-forms.pdf is missing. Reinstall SWCC; your dataset has not been replaced.');
      }
      const applicationIcon = app.isPackaged && process.platform === 'win32'
        ? nativeImage.createFromPath(join(process.resourcesPath, 'app-icon.ico')) : undefined;
      if (applicationIcon?.isEmpty()) throw new Error('The bundled application icon is missing or invalid. Reinstall SWCC; your dataset has not been replaced.');
      window = new BrowserWindow({
        title: 'SWCC — My learning portfolio',
        width: 1280, height: 900, minWidth: 520, minHeight: 550,
        ...(process.platform === 'darwin' ? {
          titleBarStyle: 'hidden' as const,
          trafficLightPosition: { x: 12, y: 12 },
        } : process.platform === 'win32' ? {
          titleBarStyle: 'hidden' as const,
          autoHideMenuBar: true,
        } : {}),
        backgroundColor: '#f2f4eb',
        ...(applicationIcon ? { icon: applicationIcon } : {}),
        webPreferences: {
          preload: join(directory, 'preload.cjs'),
          contextIsolation: true, nodeIntegration: false, sandbox: true,
        },
      });
      const rendererPath = join(directory, '../renderer/index.html');
      const devURL = !app.isPackaged ? process.env.SWCC_DEV_URL : undefined;
      if (devURL && devURL !== 'http://127.0.0.1:5173') throw new Error('The development renderer must use the local Vite server.');
      const trustedURL = devURL ? new URL(devURL).href : pathToFileURL(rendererPath).href;
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', (event, target) => { if (target !== trustedURL) event.preventDefault(); });
      window.webContents.on('will-redirect', (event, target) => { if (target !== trustedURL) event.preventDefault(); });
      window.webContents.on('will-attach-webview', event => event.preventDefault());
      window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      window.webContents.session.setPermissionCheckHandler(() => false);
      window.on('close', event => {
        if (!approvedClose) { event.preventDefault(); requestClose(); }
      });
      window.on('query-session-end', event => { if (!approvedClose) { event.preventDefault(); requestClose(); } });
      // Electron 38 documents the event but omits it from this listener's type.
      powerMonitor.on('shutdown', ((event: Electron.Event) => {
        if (!approvedClose) { event.preventDefault(); requestClose(); }
      }) as () => void);
      window.webContents.on('render-process-gone', () => {
        dialog.showErrorBox('SWCC renderer stopped', 'The window stopped responding. Unsaved edits may not be durable. Saved records remain in local storage. Forced termination cannot flush edits.');
      });
      const operations = application.operations;
      const channels: Record<string, keyof ApplicationOperations> = {
        'swcc:get-output-folder': 'getOutputFolder', 'swcc:choose-output-folder': 'chooseOutputFolder',
        'swcc:clear-output-folder': 'clearOutputFolder',
        'swcc:replace-full-dataset': 'replaceFullDataset',
        'swcc:export-portfolio': 'exportPortfolio', 'swcc:get-portfolio-progress': 'getPortfolioProgress',
        'swcc:cancel-portfolio-export': 'cancelPortfolioExport',
        'swcc:inspect-full-backup': 'inspectFullBackup', 'swcc:get-restore-progress': 'getRestoreProgress',
        'swcc:cancel-restore-preview': 'cancelRestorePreview',
        'swcc:export-forms': 'exportForms',
        'swcc:create-full-backup': 'createFullBackup', 'swcc:get-backup-progress': 'getBackupProgress',
        'swcc:cancel-full-backup': 'cancelFullBackup',
        'swcc:get-workflow': 'getWorkflow', 'swcc:complete-step': 'completeStep',
        'swcc:record-declaration': 'recordDeclaration',
        'swcc:get-state': 'getState', 'swcc:create-year': 'createYear', 'swcc:open-year': 'openYear',
        'swcc:save-draft': 'saveDraft', 'swcc:create-goal': 'createGoal', 'swcc:update-goal': 'updateGoal',
        'swcc:delete-goal': 'deleteGoal', 'swcc:acknowledge-storage': 'acknowledgeStorage',
        'swcc:create-activity': 'createActivity', 'swcc:update-activity': 'updateActivity',
        'swcc:delete-activity': 'deleteActivity', 'swcc:delete-year': 'deleteYear',
        'swcc:get-plan-readiness': 'getPlanReadiness', 'swcc:open-evidence-link': 'openEvidenceLink',
        'swcc:get-evidence': 'getEvidence', 'swcc:import-evidence': 'importEvidence',
        'swcc:replace-evidence': 'replaceEvidence', 'swcc:remove-evidence': 'removeEvidence',
        'swcc:preview-evidence': 'previewEvidence', 'swcc:open-evidence': 'openEvidence',
        'swcc:get-review': 'getReview', 'swcc:save-review-position': 'saveReviewPosition',
        'swcc:record-review-visits': 'recordReviewVisits', 'swcc:reset-review-section': 'resetReviewSection',
        'swcc:launch-review-resources': 'launchReviewResources', 'swcc:reset-review-resources': 'resetReviewResources',
        'swcc:get-review-document': 'getReviewDocument',
      };
      function trusted(event: Electron.IpcMainInvokeEvent) {
        return Boolean(window && !window.isDestroyed() && !window.webContents.isDestroyed()
          && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame
          && event.senderFrame?.url === trustedURL);
      }
      installWindowChrome(window, trusted, trustedURL);
      const unsubscribeUpdateState = updateCoordinator.subscribe(state => {
        if (state.failure === 'install') {
          approvedClose = false;
          closeCompleting = false;
          closeRequested = false;
        }
        if (window && !window.isDestroyed() && !window.webContents.isDestroyed())
          window.webContents.send('swcc:update-state-changed', state);
      });
      window.on('closed', unsubscribeUpdateState);
      for (const [channel, key] of Object.entries(channels)) {
        ipcMain.handle(channel, (event, input: unknown) => {
          if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
          if (closeCompleting) return { ok: false, error: { code: 'BUSY', message: 'SWCC is finishing a safe close. Wait before starting another operation.' } };
          if (key === 'recordReviewVisits' && (!window?.isVisible() || !window.isFocused() || window.isMinimized()))
            return { ok: false, error: { code: 'INACTIVE', message: 'Return to the active reader to track this page.' } };
          const operation = operations[key] as (input: unknown) => Promise<Result<unknown>>;
          if (key === 'exportForms') {
            if (exportingForms) return { ok: false, error: { code: 'EXPORT', message: 'A Forms PDF export is already running. Wait for it to finish before exporting again.' } };
            exportingForms = operation(input).finally(() => { exportingForms = null; });
            return exportingForms;
          }
          return operation(input);
        });
      }
      ipcMain.handle('swcc:get-update-state', event => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        if (!updateCoordinator) return { ok: false, error: { code: 'UPDATE', message: 'Update checking is not ready.' } };
        return { ok: true, value: updateCoordinator.getState() };
      });
      ipcMain.handle('swcc:set-automatic-updates', (event, enabled: unknown) => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        if (!updateCoordinator) return { ok: false, error: { code: 'UPDATE', message: 'Update preferences are not ready.' } };
        if (typeof enabled !== 'boolean') return { ok: false, error: { code: 'VALIDATION', message: 'Automatic updates must be enabled or disabled.' } };
        return updateCoordinator.setAutomaticUpdates(enabled);
      });
      ipcMain.handle('swcc:check-for-updates', event => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        if (!updateCoordinator) return { ok: false, error: { code: 'UPDATE', message: 'Update checking is not ready.' } };
        return updateCoordinator.checkForUpdates();
      });
      ipcMain.handle('swcc:download-update', event => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        if (!updateCoordinator) return { ok: false, error: { code: 'UPDATE', message: 'Updates are not ready.' } };
        return updateCoordinator.downloadUpdate();
      });
      ipcMain.handle('swcc:cancel-update-download', event => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        if (!updateCoordinator) return { ok: false, error: { code: 'UPDATE', message: 'Updates are not ready.' } };
        return updateCoordinator.cancelUpdateDownload();
      });
      ipcMain.handle('swcc:dismiss-update-notice', event => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        if (!updateCoordinator) return { ok: false, error: { code: 'UPDATE', message: 'Updates are not ready.' } };
        return updateCoordinator.dismissReadyUpdateNotice();
      });
      ipcMain.handle('swcc:restart-to-update', event => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        if (closeCompleting || (closeRequested && closeReason === 'update'))
          return { ok: false, error: { code: 'BUSY', message: 'A restart request is already being checked.' } };
        if (updateCoordinator?.getState().status !== 'ready')
          return { ok: false, error: { code: 'UPDATE', message: 'Download and verify an update before restarting to update.' } };
        requestClose('update');
        return { ok: true, value: undefined };
      });
      ipcMain.handle('swcc:open-update-installer', async event => {
        if (!trusted(event)) return { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } };
        const url = updateCoordinator?.getState().installerUrl;
        if (!url) return { ok: false, error: { code: 'UPDATE', message: 'No matching manual installer is available.' } };
        try {
          await shell.openExternal(url);
          return { ok: true, value: undefined };
        } catch {
          return { ok: false, error: { code: 'UPDATE', message: `Could not open the matching release installer. Open ${url} in your browser.` } };
        }
      });
      const readerActive = () => Boolean(window?.isVisible() && window.isFocused() && !window.isMinimized());
      ipcMain.handle('swcc:reader-active', event => trusted(event)
        ? { ok: true, value: readerActive() }
        : { ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' } });
      const notifyReaderActive = () => window?.webContents.send('swcc:reader-active-changed', readerActive());
      window.on('focus', notifyReaderActive);
      window.on('blur', notifyReaderActive);
      window.on('show', notifyReaderActive);
      window.on('hide', notifyReaderActive);
      window.on('minimize', notifyReaderActive);
      window.on('restore', notifyReaderActive);
      ipcMain.handle('swcc:complete-close', async (event, input?: { reason?: string; error?: string }) => {
        if (!trusted(event) || !closeRequested) return { ok: false, error: { code: 'IPC', message: 'No close request is pending.' } };
        const updating = closeReason === 'update';
        if (updating !== (input?.reason === 'update') || closeCompleting)
          return { ok: false, error: { code: 'IPC', message: 'This close request is no longer pending. Request restart again.' } };
        if (updating) closeRequested = false;
        if (input?.error) return { ok: false, error: { code: 'UPDATE', message: input.error } };
        closeCompleting = true;
        try {
          const nextAction = updating ? 'choose Restart to update again' : 'close SWCC deliberately';
          if (updating && exportingForms) return { ok: false, error: { code: 'BUSY', message: `A Forms PDF export is still running. Finish it, then ${nextAction}.` } };
          await exportingForms;
          const progress = await operations.getBackupProgress();
          if (!progress.ok || progress.value.phase !== 'idle') return {
            ok: false, error: { code: 'BUSY', message: `A full backup is still running. Wait for it to finish or cancel it, then ${nextAction}.` },
          };
          const portfolio = await operations.getPortfolioProgress();
          if (!portfolio.ok || portfolio.value.phase !== 'idle') return {
            ok: false, error: { code: 'BUSY', message: `A portfolio export is still running. Wait for it to finish or cancel it, then ${nextAction}.` },
          };
          const restore = await operations.getRestoreProgress();
          if (!restore.ok || !['idle', 'preview'].includes(restore.value.phase)) return {
            ok: false, error: { code: 'BUSY', message: ['protecting', 'moving', 'reopening', 'verifying', 'recovering'].includes(restore.ok ? restore.value.phase : '')
              ? `Dataset replacement is still running. Wait for validation or recovery, then ${nextAction}.`
              : `Backup inspection is still running. Wait for it or cancel inspection, then ${nextAction}.` },
          };
          const cancelled = await operations.cancelRestorePreview();
          if (!cancelled.ok) return cancelled;
          const drained = await application!.drainMutations();
          if (!drained.ok) return drained;
          if (updating) {
            const installed = await updateCoordinator!.installReadyUpdate(() => { approvedClose = true; });
            if (!installed.ok) approvedClose = false;
            return installed;
          }
          approvedClose = true;
          // Allow the IPC acknowledgement to reach the renderer before destruction.
          setImmediate(() => app.quit());
          return { ok: true, value: undefined };
        } finally { if (!approvedClose) closeCompleting = false; }
      });
      if (devURL) await window.loadURL(trustedURL);
      else await window.loadFile(rendererPath);
      updateCoordinator.startAutomaticUpdates();
    } catch (error) {
      dialog.showErrorBox('SWCC cannot open local records', `${error instanceof Error ? error.message : String(error)}\nStorage: ${storageRoot}\nNo empty replacement dataset was created. Preserve this folder and seek help before attempting recovery.`);
      application?.close();
      application = null;
      approvedClose = true;
      app.quit();
    }
  });
}
