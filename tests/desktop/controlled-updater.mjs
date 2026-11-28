import { appendFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';

function record(entry) {
  const log = process.env.SWCC_TEST_UPDATER_LOG;
  if (log) appendFileSync(log, `${JSON.stringify(entry)}\n`);
}

class ControlledUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  allowDowngrade = true;

  async checkForUpdates() {
    record({
      type: 'check',
      autoDownload: this.autoDownload,
      autoInstallOnAppQuit: this.autoInstallOnAppQuit,
      allowPrerelease: this.allowPrerelease,
      allowDowngrade: this.allowDowngrade,
    });
    await new Promise(resolve => setTimeout(resolve, 100));
    if (process.env.SWCC_TEST_UPDATER_SCENARIO === 'failure') {
      throw new Error('The controlled release service failed.');
    }

    const version = process.env.SWCC_TEST_UPDATER_VERSION ?? '0.3.0';
    const updateInfo = { version, files: [], releaseDate: new Date().toISOString() };
    const isUpdateAvailable = process.env.SWCC_TEST_UPDATER_SCENARIO === 'available';
    this.emit(isUpdateAvailable ? 'update-available' : 'update-not-available', updateInfo);
    return { isUpdateAvailable, updateInfo };
  }

  async downloadUpdate() {
    record({ type: 'download' });
    throw new Error('A check must not download an update.');
  }

  quitAndInstall() {
    record({ type: 'install' });
  }
}

export const autoUpdater = new ControlledUpdater();
