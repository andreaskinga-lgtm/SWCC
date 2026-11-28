import type { ElectronApplication } from '@playwright/test';

export function desktopEnvironment(overrides: Record<string, string> = {}): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...process.env, ...overrides })) {
    // Windows enables Node mode even when this variable is an empty string.
    if (name !== 'ELECTRON_RUN_AS_NODE' && value !== undefined) environment[name] = value;
  }
  return environment;
}

export async function closeDesktop(desktop: ElectronApplication): Promise<void> {
  // Teardown must not wait on save/operation guards deliberately exercised by tests.
  if (desktop.windows().length) {
    await desktop.evaluate(({ app, BrowserWindow }) => {
      app.removeAllListeners('before-quit');
      for (const window of BrowserWindow.getAllWindows()) window.removeAllListeners('close');
    });
  }
  await desktop.close();
}
