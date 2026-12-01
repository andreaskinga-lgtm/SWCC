import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import type { WindowState } from '../../src/shared/window-chrome.js';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { closeDesktop, desktopEnvironment } from './environment.js';

declare global {
  interface Window {
    windowBridgeStates: WindowState[];
    stopWindowBridgeStates: () => void;
  }
}

let desktop: ElectronApplication;
let page: Page;
let root: string;
const consoleLocked = process.platform === 'darwin' && /"IOConsoleLocked"\s*=\s*Yes/.test(
  execFileSync('ioreg', ['-n', 'Root', '-d1'], { encoding: 'utf8' }),
);

async function focusNativeWindow() {
  await desktop.evaluate(({ app, BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.show();
    if (process.platform === 'darwin') app.focus({ steal: true });
    window.focus();
  });
  await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isVisible())).toBe(true);
  if (!consoleLocked) {
    await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isFocused())).toBe(true);
  }
}

test.beforeEach(async () => {
  root = resolve('.work', `window-bridge-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  desktop = await electron.launch({
    executablePath: process.env.SWCC_PACKAGED_EXECUTABLE,
    args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${root}`],
    env: desktopEnvironment(),
  });
  page = await desktop.firstWindow();
  await page.context().setOffline(true);
  await expect(page).toHaveURL(/^file:/);
  await page.waitForLoadState('load');
  await expect(page.getByRole('heading', { name: 'Your year packages', exact: true })).toBeVisible();
});

test.afterEach(async () => {
  if (desktop) await closeDesktop(desktop);
  rmSync(root, { recursive: true, force: true });
});

test('window bridge reports native maximize and restore state and unsubscribes', async () => {
  const initial = await page.evaluate(async () => {
    const bridge = window.swccWindow;
    window.windowBridgeStates = [];
    window.stopWindowBridgeStates = bridge.onStateChanged(state => window.windowBridgeStates.push(state));
    return { platform: bridge.platform, state: await bridge.getState() };
  });
  expect(initial.platform).toBe(process.platform);
  expect(initial.state).toMatchObject({
    ok: true,
    value: { platform: process.platform, maximized: false, fullScreen: false },
  });

  const maximized = await page.evaluate(() =>
    window.swccWindow.toggleMaximize());
  expect(maximized).toMatchObject({ ok: true, value: { maximized: true } });
  await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isMaximized())).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    window.windowBridgeStates.some(state => state.maximized))).toBe(true);

  const restored = await page.evaluate(() =>
    window.swccWindow.toggleMaximize());
  expect(restored).toMatchObject({ ok: true, value: { maximized: false } });
  await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isMaximized())).toBe(false);
  await expect.poll(() => page.evaluate(() =>
    window.windowBridgeStates.at(-1)?.maximized)).toBe(false);

  await page.evaluate(() => {
    window.stopWindowBridgeStates();
    window.windowBridgeStates = [];
  });
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
  await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isMaximized())).toBe(true);
  expect(await page.evaluate(() => window.windowBridgeStates)).toEqual([]);
});

test('window bridge minimizes the native window and reports focus when restored', async () => {
  await focusNativeWindow();
  await page.evaluate(() => {
    window.windowBridgeStates = [];
    window.stopWindowBridgeStates = window.swccWindow
      .onStateChanged(state => window.windowBridgeStates.push(state));
  });
  const minimized = await page.evaluate(() =>
    window.swccWindow.minimize());
  expect(minimized).toEqual({ ok: true, value: null });
  await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true);
  await expect.poll(() => page.evaluate(() =>
    window.windowBridgeStates.at(-1)?.focused)).toBe(false);

  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore());
  await expect.poll(() => desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false);
  await focusNativeWindow();
  const focused = await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isFocused());
  await expect.poll(() => page.evaluate(() =>
    window.windowBridgeStates.at(-1)?.focused)).toBe(focused);
  expect(await page.evaluate(() =>
    window.swccWindow.getState()))
    .toMatchObject({ ok: true, value: { focused } });
});

test.describe('interactive desktop', () => {
  test.skip(consoleLocked, 'macOS console is locked; native full-screen requires an interactive desktop.');
  test('window bridge subscriptions track native full-screen transitions', async () => {
    await focusNativeWindow();
    await page.evaluate(() => {
      window.windowBridgeStates = [];
      window.stopWindowBridgeStates = window.swccWindow
        .onStateChanged(state => window.windowBridgeStates.push(state));
    });
    await desktop.evaluate(({ BrowserWindow }) => new Promise<void>(resolve => {
      const window = BrowserWindow.getAllWindows()[0];
      window.once('enter-full-screen', () => resolve());
      window.setFullScreen(true);
    }));
    await expect.poll(() => page.evaluate(() =>
      window.windowBridgeStates.at(-1)?.fullScreen)).toBe(true);
    expect(await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isFullScreen())).toBe(true);
    expect(await page.evaluate(() => window.swccWindow.getState()))
      .toMatchObject({ ok: true, value: { fullScreen: true } });

    await desktop.evaluate(({ BrowserWindow }) => new Promise<void>(resolve => {
      const window = BrowserWindow.getAllWindows()[0];
      window.once('leave-full-screen', () => resolve());
      window.setFullScreen(false);
    }));
    await expect.poll(() => page.evaluate(() =>
      window.windowBridgeStates.at(-1)?.fullScreen)).toBe(false);
    expect(await desktop.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isFullScreen())).toBe(false);
  });
});

test('window bridge close enters the native close guard before acknowledgement', { tag: '@smoke' }, async () => {
  const observation = await desktop.evaluateHandle(({ BrowserWindow }) => ({
    closed: new Promise<boolean>(resolve => {
      BrowserWindow.getAllWindows()[0].once('close', event => resolve(event.defaultPrevented));
    }),
  }));
  const nativeCloseWasPrevented = observation.evaluate(async observation => observation.closed);
  const closed = desktop.waitForEvent('close');
  const outcome = await page.evaluate(async () => {
    let requested = false;
    const unsubscribe = window.swcc.onCloseRequested(() => { requested = true; });
    const result = await window.swccWindow.close();
    unsubscribe();
    return { result, requested };
  });
  expect(outcome.result).toEqual({ ok: true, value: null });
  expect(outcome.requested).toBe(true);
  expect(await nativeCloseWasPrevented).toBe(true);
  await closed;
});
