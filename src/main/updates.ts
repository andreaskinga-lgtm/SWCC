import type { AppUpdater } from 'electron-updater';
import type { OperationError, Result, UpdateState } from '../shared/application.js';

export type UpdateProvider = Pick<AppUpdater,
  'autoDownload' | 'autoInstallOnAppQuit' | 'allowPrerelease' | 'allowDowngrade' | 'checkForUpdates'>;

export interface UpdateCoordinator {
  getState(): UpdateState;
  checkForUpdates(): Promise<Result<UpdateState>>;
  subscribe(listener: (state: UpdateState) => void): () => void;
}

export function createUpdateCoordinator(
  updater: UpdateProvider,
  currentVersion: string,
  available: boolean,
): UpdateCoordinator {
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;

  const unavailableMessage = 'Update checks are unavailable in a development build.';
  let state: UpdateState = available
    ? { currentVersion, status: 'idle' }
    : { currentVersion, status: 'unavailable', message: unavailableMessage };
  let checkPromise: Promise<Result<UpdateState>> | null = null;
  const listeners = new Set<(state: UpdateState) => void>();

  function publish(next: UpdateState) {
    state = next;
    for (const listener of listeners) listener({ ...next });
  }

  return {
    getState: () => ({ ...state }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    checkForUpdates() {
      if (!available) {
        const error: OperationError = { code: 'UPDATE', message: unavailableMessage };
        return Promise.resolve({ ok: false, error });
      }
      if (checkPromise) return checkPromise;

      publish({ currentVersion, status: 'checking' });
      checkPromise = Promise.resolve().then(async () => {
        try {
          const result = await updater.checkForUpdates();
          if (!result) throw new Error('The update provider returned no result.');
          const next: UpdateState = result.isUpdateAvailable
            ? { currentVersion, status: 'available', candidateVersion: result.updateInfo.version }
            : { currentVersion, status: 'no-update' };
          publish(next);
          return { ok: true, value: next };
        } catch (failure) {
          const message = failure instanceof Error ? failure.message : String(failure);
          const error: OperationError = { code: 'UPDATE', message: message || 'The update check failed. Try again.' };
          const next: UpdateState = { currentVersion, status: 'error', message: error.message };
          publish(next);
          return { ok: false, error };
        } finally {
          checkPromise = null;
        }
      });
      return checkPromise;
    },
  };
}
