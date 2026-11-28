import { ipcMain } from 'electron';
import type { BrowserWindow } from 'electron';
import type { Result } from '../shared/application.js';
import type { WindowState } from '../shared/window-chrome.js';

export function installWindowChrome(
  window: BrowserWindow,
  trusted: (event: Electron.IpcMainInvokeEvent) => boolean,
  trustedURL: string,
): void {
  const state = (): WindowState => ({
    platform: process.platform,
    maximized: window.isMaximized(),
    fullScreen: window.isFullScreen(),
    focused: window.isFocused(),
  });
  const available = () => !window.isDestroyed() && !window.webContents.isDestroyed();
  const handlers: Record<string, () => WindowState | null> = {
    'swcc-window:get-state': state,
    'swcc-window:minimize': () => {
      window.minimize();
      return null;
    },
    'swcc-window:close': () => {
      window.close();
      return null;
    },
    'swcc-window:toggle-maximize': () => {
      if (window.isMaximized()) window.unmaximize();
      else window.maximize();
      return state();
    },
  };
  for (const [channel, operation] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event): Result<WindowState | null> => {
      try {
        if (!available() || !trusted(event)) return {
          ok: false, error: { code: 'IPC', message: 'Request denied: untrusted application content.' },
        };
        return { ok: true, value: operation() };
      } catch (error) {
        console.error(`SWCC window operation failed (${channel}).`, error);
        return { ok: false, error: { code: 'IPC', message: 'The window operation failed. Keep SWCC open and try again.' } };
      }
    });
  }
  const notify = () => {
    if (available() && window.webContents.getURL() === trustedURL)
      window.webContents.send('swcc-window:state-changed', state());
  };
  const events = ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'focus', 'blur', 'minimize', 'restore'] as const;
  const emitter: NodeJS.EventEmitter = window;
  for (const event of events) emitter.on(event, notify);
  window.once('closed', () => {
    for (const event of events) emitter.removeListener(event, notify);
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
  });
}
