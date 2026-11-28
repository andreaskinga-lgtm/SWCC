import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createReadStream, readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';

export interface InstalledUpdatePayloads {
  artifact: string;
  artifacts: Record<string, string>;
}

export function serveInstalledUpdatePayload(
  fixture: InstalledUpdatePayloads,
  path: string,
  mode: 'valid' | 'invalid' | 'slow',
  response: ServerResponse,
) {
  const artifact = Object.entries(fixture.artifacts).find(([name]) => path === `/${name}`)?.[1];
  if (!artifact) return false;
  if (mode === 'invalid') response.end('Not the signed ZIP in the manifest');
  else if (mode === 'slow') {
    const bytes = readFileSync(artifact);
    response.writeHead(200, { 'Content-Length': bytes.length });
    response.write(bytes.subarray(0, 1024));
  } else createReadStream(artifact).pipe(response);
  return true;
}

export async function dismissInstalledUpdateNotice(page: Page) {
  const notice = page.getByRole('status', { name: 'Update ready notice' });
  await expect(notice).toHaveCount(0);
  const navigation = page.getByRole('navigation');
  await navigation.getByRole('button', { name: 'All years', exact: true }).click();
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Dismiss update notice', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await navigation.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restart to update', exact: true })).toBeVisible();
}
