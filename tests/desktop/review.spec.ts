import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dismissActionFeedback, expectActionFeedback } from './feedback-helpers.js';
import { closeDesktop, desktopEnvironment } from './environment.js';

let desktop: ElectronApplication;
let page: Page;
let root: string;
let assetErrors: string[];
async function launch() {
  desktop = await electron.launch({
    executablePath: process.env.SWCC_PACKAGED_EXECUTABLE,
    args: [...(process.env.SWCC_PACKAGED_EXECUTABLE ? [] : ['.']), `--user-data-dir=${root}`],
    env: desktopEnvironment(),
  });
  page = await desktop.firstWindow();
  assetErrors = [];
  page.on('console', message => {
    if (/Warning:.*(font|CMap|fetch)|Unable to load|Setting up fake worker/i.test(message.text())) assetErrors.push(message.text());
  });
  page.on('requestfailed', request => { if (/pdf-assets|pdf\.worker/.test(request.url())) assetErrors.push(request.failure()?.errorText ?? request.url()); });
  await page.context().setOffline(true);
  const runtime = await desktop.evaluate(({ app, BrowserWindow }) => ({
    packaged: app.isPackaged, url: BrowserWindow.getAllWindows()[0].webContents.getURL(), storage: app.getPath('userData'),
  }));
  expect(runtime.packaged).toBe(Boolean(process.env.SWCC_PACKAGED_EXECUTABLE));
  expect(runtime.url).toMatch(/^file:/);
  expect(runtime.storage).toBe(root);
  await activate();
}
async function activate() {
  await desktop.evaluate(({ app, BrowserWindow }) => {
    app.focus({ steal: true });
    const reader = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('file:'))!;
    reader.show();
    reader.focus();
  });
}
test.beforeEach(async () => {
  root = resolve('.work', `review-${randomUUID()}`);
  mkdirSync(root, { recursive: true });
  await launch();
  await page.getByRole('button', { name: 'I understand' }).click();
  await expect(page.getByRole('button', { name: 'Create year package', exact: true })).toBeEnabled();
  await page.getByLabel('New package year').fill('2026');
  await page.getByLabel('New package year').press('Enter');
  await expect(page.getByRole('heading', { name: 'Year overview' })).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
});
test.afterEach(async () => {
  if (desktop) await closeDesktop(desktop);
  rmSync(root, { recursive: true, force: true });
  expect(assetErrors).toEqual([]);
});
async function review() {
  return page.evaluate(async () => {
    const state = await window.swcc.getState();
    if (!state.ok || !state.value.selectedPackage) throw new Error('No selected year');
    const result = await window.swcc.getReview(state.value.selectedPackage.id);
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  });
}
async function goTo(number: number, active = true) {
  if (active) await activate();
  await page.getByLabel('Physical PDF page', { exact: true }).fill(String(number));
  await page.getByLabel('Physical PDF page', { exact: true }).press('Enter');
  await expect(page.getByRole('img', { name: `Supplied Code of Ethics, physical page ${number}`, exact: true })).toBeVisible();
}
async function readerGeometry() {
  return page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
    const canvas = root.querySelector('canvas')!;
    const rect = canvas.getBoundingClientRect();
    const viewport = root.getBoundingClientRect();
    const style = getComputedStyle(root);
    return {
      pageWidth: rect.width,
      pageHeight: rect.height,
      pixelWidth: canvas.width,
      pixelRatio: window.devicePixelRatio,
      usableWidth: root.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      horizontalOverflow: root.scrollWidth - root.clientWidth,
      documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
      passage: (viewport.top + root.clientTop - rect.top) / rect.height,
      readerTop: viewport.top,
      readerBottom: viewport.bottom,
    };
  });
}
async function resizeReader(width: number, height: number) {
  await page.setViewportSize({ width, height });
  const actual = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, focused: document.hasFocus() }));
  const native = await desktop.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('file:'))!;
    return { bounds: window.getBounds(), content: window.getContentBounds(), display: screen.getDisplayMatching(window.getBounds()).workAreaSize };
  });
  console.log('Review controlled viewport', { requested: { width, height }, actual, native });
  expect(actual).toMatchObject({ width, height, focused: true });
  await expect(page.locator('canvas')).toBeVisible();
}

test('Auto fits narrow windows and caps document zoom at 100% in wide and ultrawide windows', async () => {
  await goTo(19);
  for (const width of [620, 1440, 2200, 3200]) {
    await resizeReader(width, 1000);
    await expect.poll(async () => {
      const geometry = await readerGeometry();
      return Math.abs(geometry.pageWidth - Math.min(geometry.usableWidth, 816));
    }).toBeLessThanOrEqual(1);
    await expect(page.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const geometry = await readerGeometry();
    expect(geometry.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(geometry.documentOverflow).toBeLessThanOrEqual(1);
    expect(geometry.pixelWidth).toBeGreaterThanOrEqual(Math.floor(geometry.pageWidth * geometry.pixelRatio));
    if (width >= 1440) {
      await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText(`${Math.round(Math.min(100, geometry.usableWidth / 816 * 100))}%`);
      expect(await page.getByRole('complementary').filter({ has: page.getByRole('heading', { name: 'Section checklist' }) }).evaluate(element => element.getBoundingClientRect().width)).toBe(290);
    } else {
      expect(geometry.pageWidth).toBeLessThan(816);
    }
  }
  await resizeReader(1000, 800);
  await expect.poll(async () => Number.parseInt((await page.getByLabel('PDF zoom', { exact: true }).textContent())!, 10)).toBeLessThan(100);
  const automatic = Number.parseInt((await page.getByLabel('PDF zoom', { exact: true }).textContent())!, 10);
  expect(automatic).toBeLessThan(100);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText(`${automatic + 10}%`);
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText(`${automatic}%`);
  await resizeReader(3200, 1000);
  await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Year overview' })).toBeVisible();
  await expect.poll(() => page.getByRole('main').evaluate(element => element.getBoundingClientRect().width)).toBeLessThanOrEqual(1500);
});

test('manual document zoom locks text size and preserves the reading passage across width and stacking transitions', async () => {
  await resizeReader(2200, 800);
  await goTo(19);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('110%');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('120%');
  await expect(page.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
    root.scrollTop = root.querySelector('canvas')!.getBoundingClientRect().height * 0.3;
  });
  await expect.poll(async () => (await review()).offset).toBeCloseTo(0.3, 2);
  const original = await readerGeometry();
  for (const width of [2200, 620, 1000, 1440]) {
    await resizeReader(width, 800);
    await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('19');
    await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('120%');
    await expect.poll(async () => {
      const geometry = await readerGeometry();
      return Math.abs(geometry.pageWidth - 816 * 1.2);
    }).toBeLessThanOrEqual(1);
    await expect.poll(async () => Math.abs((await readerGeometry()).passage - original.passage)).toBeLessThan(0.003);
    expect((await readerGeometry()).documentOverflow).toBeLessThanOrEqual(1);
    const horizontalScroll = await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
      root.scrollLeft = root.scrollWidth;
      return root.scrollLeft;
    });
    if ((await readerGeometry()).usableWidth < 816 * 1.2) expect(horizontalScroll).toBeGreaterThan(0);
    else expect(horizontalScroll).toBe(0);
    if (width === 620) {
      const checklistTop = await page.getByRole('heading', { name: 'Section checklist' }).evaluate(element => element.getBoundingClientRect().top);
      expect(checklistTop).toBeGreaterThan((await readerGeometry()).readerBottom);
    }
  }
  await resizeReader(2200, 800);
  await page.getByRole('button', { name: 'Auto', exact: true }).click();
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('100%');
  await expect.poll(async () => Math.abs((await readerGeometry()).passage - original.passage)).toBeLessThan(0.003);
});

test('native maximize and restore retain Auto and the reading passage with only necessary boundary clamping', async () => {
  await goTo(14);
  const viewport = page.getByRole('region', { name: 'PDF page viewport' });
  await viewport.evaluate(root => { root.scrollTop = root.querySelector('canvas')!.getBoundingClientRect().height * 0.2; });
  await expect.poll(async () => (await review()).offset).toBeCloseTo(0.2, 2);
  const original = await readerGeometry();
  for (const maximize of [true, false]) {
    const previous = await readerGeometry();
    await desktop.evaluate(({ BrowserWindow }, maximize) => {
      const reader = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('file:'))!;
      if (maximize) reader.maximize();
      else reader.unmaximize();
    }, maximize);
    await expect.poll(() => desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized())).toBe(maximize);
    const native = await desktop.evaluate(({ BrowserWindow, screen }) => {
      const reader = BrowserWindow.getAllWindows()[0];
      return { bounds: reader.getBounds(), content: reader.getContentBounds(), display: screen.getDisplayMatching(reader.getBounds()).workAreaSize };
    });
    console.log('Review native window', { maximize, native, viewport: await page.evaluate(() => ({ width: innerWidth, height: innerHeight, focused: document.hasFocus() })) });
    await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('14');
    await expect(page.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => {
      const geometry = await readerGeometry();
      return Math.abs(geometry.pageWidth - Math.min(geometry.usableWidth, 816));
    }).toBeLessThanOrEqual(1);
    await expect.poll(async () => {
      const expected = await viewport.evaluate((root, passage) => {
        const height = root.querySelector('canvas')!.getBoundingClientRect().height;
        const padding = parseFloat(getComputedStyle(root).paddingTop);
        const offset = Math.max(0, Math.min(passage * height + padding, root.scrollHeight - root.clientHeight));
        return (offset - padding) / height;
      }, previous.passage);
      return Math.abs((await readerGeometry()).passage - expected);
    }).toBeLessThan(0.003);
    if (maximize) expect((await readerGeometry()).pageWidth).toBeGreaterThanOrEqual(original.pageWidth - 1);
    else expect((await readerGeometry()).pageWidth).toBeCloseTo(original.pageWidth, 0);
  }
});

test('manual zoom changes by ten points with clamped limits; Auto restores the 100% ceiling and survives restart', async () => {
  await resizeReader(2200, 800);
  await goTo(19);
  const steps = [
    ...[90, 80, 70, 60, 50, 40, 30, 25].map(zoom => ({ zoom, direction: 'out' })),
    ...[35, 45, 55, 65, 75, 85, 95, 105, 115, 125, 135, 145, 155, 165, 175, 185, 195, 200].map(zoom => ({ zoom, direction: 'in' })),
  ];
  for (const { zoom, direction } of steps) {
    await page.getByRole('button', { name: `Zoom ${direction}`, exact: true }).click();
    await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText(`${zoom}%`);
    await expect.poll(async () => {
      const geometry = await readerGeometry();
      return Math.abs(geometry.pageWidth / 816 - zoom / 100);
    }).toBeLessThan(0.002);
    if (zoom === 25) {
      await expect(page.getByRole('button', { name: 'Zoom out', exact: true })).toBeDisabled();
      await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).click();
      await expect.poll(async () => (await review()).zoom).toBe(25);
      await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
      await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('25%');
    } else await expect(page.getByRole('button', { name: 'Zoom out', exact: true })).toBeEnabled();
  }
  await expect(page.getByRole('button', { name: 'Zoom in', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).hover();
  await expect(page.getByRole('button', { name: 'Zoom in', exact: true })).toHaveCSS('cursor', 'not-allowed');
  for (const zoom of [190, 180, 170, 160, 150, 140, 130, 120, 110, 100]) {
    await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText(`${zoom}%`);
  }
  await page.getByRole('navigation').getByRole('button', { name: 'Year overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Year overview' })).toBeVisible();
  await expect.poll(async () => (await review()).zoom).toBe(100);
  expect((await review()).zoomMode).toBe('manual');
  await page.setViewportSize({ width: 2200, height: 800 });
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('19');
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('100%');
  await expect.poll(async () => {
    const geometry = await readerGeometry();
    return Math.abs(geometry.pageWidth - 816);
  }).toBeLessThanOrEqual(1);
  const auto = page.getByRole('button', { name: 'Auto', exact: true });
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await auto.click();
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('100%');
  await expect.poll(async () => (await review()).zoomMode).toBe('auto');
  await desktop.close();
  await launch();
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('19');
  await expect(page.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => {
    const geometry = await readerGeometry();
    return Math.abs(geometry.pageWidth - Math.min(geometry.usableWidth, 816));
  }).toBeLessThanOrEqual(1);
});

test('disabled zoom-out control shows an unavailable cursor instead of a busy cursor', async () => {
  const zoomOut = page.getByRole('button', { name: 'Zoom out', exact: true });
  await expect(zoomOut).toBeEnabled();
  for (let clicks = 0; clicks < 8; clicks++) {
    if (await zoomOut.isDisabled()) break;
    await zoomOut.click();
    await expect(page.locator('canvas')).toBeVisible();
  }
  await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('25%');
  await expect(zoomOut).toBeDisabled();
  await zoomOut.hover();
  await expect(zoomOut).toHaveCSS('cursor', 'not-allowed');
});

for (const rejected of [false, true]) test(`reader activation ${rejected ? 'rejection' : 'failed Result'} is visible and retry resumes actual viewport tracking`, async () => {
  await desktop.evaluate(({ ipcMain }, rejectQuery) => {
    ipcMain.removeHandler('swcc:reader-active');
    ipcMain.handle('swcc:reader-active', () => {
      if (rejectQuery) throw new Error('activation connection interrupted');
      return { ok: false, error: { code: 'IPC', message: 'activation connection interrupted' } };
    });
  }, rejected);
  await goTo(4, false);
  await expect(page.getByRole('alert')).toContainText(rejected ? 'The desktop connection failed' : 'activation connection interrupted');
  expect((await review()).visitedPages).not.toContain(4);
  await desktop.evaluate(({ ipcMain, BrowserWindow }) => {
    ipcMain.removeHandler('swcc:reader-active');
    ipcMain.handle('swcc:reader-active', () => ({ ok: true, value: BrowserWindow.getAllWindows()[0].isFocused() }));
  });
  await page.getByRole('button', { name: 'Retry review tracking', exact: true }).click();
  await expect.poll(async () => (await review()).visitedPages).toContain(4);
  await expect(page.getByRole('button', { name: 'Retry review tracking', exact: true })).toHaveCount(0);
});

test('local real PDF display checks only visited pages; jumps, years and restart retain honest progress', { tag: '@packaged' }, async () => {
  const remoteRequests: string[] = [];
  page.on('request', request => { if (/^https?:/.test(request.url())) remoteRequests.push(request.url()); });
  await expect(page.getByRole('img', { name: 'Supplied Code of Ethics, physical page 1', exact: true })).toBeVisible();
  expect(page.workers().some(worker => /^file:.*pdf\.worker/.test(worker.url()))).toBe(true);
  await expect.poll(() => page.locator('canvas').evaluate(element => {
    const canvas = element as HTMLCanvasElement;
    if (canvas.hidden || !canvas.width || !canvas.height) return 0;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] > 0 && pixels[index] < 100 && pixels[index + 1] < 100 && pixels[index + 2] < 100) dark++;
    }
    return dark / (pixels.length / 4);
  })).toBeGreaterThan(0.001);
  await goTo(11);
  await expect.poll(async () => (await review()).visitedPages).toContain(11);
  expect((await review()).readiness.sections.find(section => section.id === 'principle-ii')?.checked).toBe(false);
  await goTo(15);
  await expect.poll(async () => (await review()).visitedPages).toContain(15);
  expect((await review()).visitedPages).not.toContain(12);
  for (const number of [12, 13, 14]) {
    await goTo(number);
    await expect.poll(async () => (await review()).visitedPages).toContain(number);
  }
  await expect(page.getByRole('button', { name: 'Reset Principle II: Competence and Integrity', exact: true })).toBeVisible();
  await goTo(48);
  await expect(page.getByRole('button', { name: 'Open resources', exact: true })).toBeVisible();
  expect((await review()).readiness.ready).toBe(false);
  await resizeReader(2200, 800);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(async () => (await review()).zoom).toBe(110);
  await page.getByRole('button', { name: 'All years', exact: true }).click();
  await page.getByLabel('New package year').fill('2025');
  await page.getByLabel('New package year').press('Enter');
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Supplied Code of Ethics, physical page 1', exact: true })).toBeVisible();
  expect((await review()).visitedPages).not.toContain(48);
  await page.getByLabel('Year package').selectOption({ label: '2026' });
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('48');
  await desktop.close();
  await launch();
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('48');
  expect((await review()).zoom).toBe(110);
  expect((await review()).zoomMode).toBe('manual');
  expect((await review()).visitedPages).toEqual(expect.arrayContaining([11, 12, 13, 14, 15, 48]));
  expect(remoteRequests).toEqual([]);
});

test('classic scrollbars do not repeatedly hide a rendered PDF page', { tag: '@packaged' }, async () => {
  await page.addStyleTag({ content: '.pdf-viewport::-webkit-scrollbar { width: 16px; height: 16px; }' });
  await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(element => {
    const viewport = element as HTMLElement;
    viewport.style.width = '500px';
    viewport.style.height = '300px';
    viewport.style.minHeight = '300px';
  });
  await goTo(14);
  await expect.poll(async () => {
    const geometry = await readerGeometry();
    return Math.abs(geometry.pageWidth - geometry.usableWidth);
  }).toBeLessThanOrEqual(1);
  expect((await readerGeometry()).horizontalOverflow).toBeLessThanOrEqual(1);
  const stayedVisible = await page.getByRole('img', { name: 'Supplied Code of Ethics, physical page 14', exact: true }).evaluate(async element => {
    for (let frame = 0; frame < 30; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const canvas = element as HTMLCanvasElement;
      if (canvas.hidden || !canvas.width || !canvas.height || !canvas.getBoundingClientRect().width) return false;
    }
    return true;
  });
  expect(stayedVisible).toBe(true);
});

test('reader fills the available height beneath the heading and toolbar in tall windows', async () => {
  for (const height of [1200, 1600]) {
    await page.setViewportSize({ width: 1500, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByRole('heading', { name: 'Standards review', exact: true })).toBeVisible();
    await expect(page.getByLabel('Physical PDF page', { exact: true })).toBeInViewport();
    await expect(page.locator('canvas')).toBeVisible();
    await expect.poll(async () => page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
      const reader = root.parentElement!.getBoundingClientRect();
      return Math.abs(window.innerHeight - 24 - reader.bottom);
    })).toBeLessThanOrEqual(2);
    const dimensions = await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
      const viewport = root.getBoundingClientRect();
      const reader = root.parentElement!.getBoundingClientRect();
      return {
        window: { width: window.innerWidth, height: window.innerHeight },
        top: viewport.top, height: viewport.height,
        available: window.innerHeight - viewport.top - (reader.bottom - viewport.bottom) - 24,
      };
    });
    test.info().annotations.push({ type: 'actual-reader-geometry', description: JSON.stringify(dimensions) });
    console.log('Review available-height geometry', dimensions);
    expect(dimensions.window).toEqual({ width: 1500, height });
    expect(dimensions.height).toBeCloseTo(dimensions.available, 0);
    if (height === 1600) expect(dimensions.height).toBeGreaterThan(830);
  }
});

test('compact windows keep PDF scrolling contained and checklist and reader controls reachable', async () => {
  await goTo(48);
  await expect.poll(async () => (await review()).visitedPages).toContain(48);
  await goTo(19);
  const viewport = page.getByRole('region', { name: 'PDF page viewport' });
  for (const size of [
    { width: 1200, height: 480 },
    { width: 620, height: 800 },
    { width: 620, height: 300 },
    { width: 500, height: 300 },
  ]) {
    await page.setViewportSize(size);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('canvas')).toBeVisible();
    const dimensions = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    test.info().annotations.push({ type: 'actual-compact-viewport', description: JSON.stringify(dimensions) });
    console.log('Review compact viewport', dimensions);
    expect(dimensions).toEqual(size);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (size.width <= 850) {
      const reader = await page.getByRole('region', { name: 'PDF page viewport' }).boundingBox();
      const checklist = await page.getByRole('heading', { name: 'Section checklist', exact: true }).boundingBox();
      expect(checklist!.y).toBeGreaterThan(reader!.y + reader!.height);
    }
    await viewport.evaluate(root => root.scrollIntoView({ block: 'end' }));
    const toolbarPosition = await page.getByLabel('Physical PDF page', { exact: true }).boundingBox();
    await expect.poll(() => viewport.evaluate(root => {
      root.scrollTop = 100;
      return root.scrollTop;
    })).toBeGreaterThan(0);
    const documentScroll = await page.evaluate(() => scrollY);
    await viewport.evaluate(root => { root.scrollTop += 30; });
    expect(await page.evaluate(() => scrollY)).toBe(documentScroll);
    expect((await page.getByLabel('Physical PDF page', { exact: true }).boundingBox())!.y).toBeCloseTo(toolbarPosition!.y, 0);
    const missingItems = page.getByRole('list', { name: 'Step 1 missing items' }).getByRole('listitem').last();
    await missingItems.evaluate(item => item.scrollIntoView({ block: 'end' }));
    await expect(missingItems).toBeInViewport();
    const resources = page.getByRole('button', { name: 'Open resources', exact: true });
    await resources.evaluate(button => button.scrollIntoView({ block: 'end' }));
    await expect(resources).toBeInViewport();
    expect(await resources.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })).toBe(true);
    const finalSection = page.getByRole('button', { name: /^Principle VIII:/ });
    await finalSection.evaluate(button => button.scrollIntoView({ block: 'end' }));
    await expect(finalSection).toBeInViewport();
    await finalSection.click();
    await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('38');
    await page.getByRole('button', { name: 'Next PDF page', exact: true }).click();
    await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('39');
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Auto', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expect(page.locator('canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Previous PDF page', exact: true }).click();
    await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('38');
    await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).focus();
    await expect(page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true })).toBeFocused();
  }
});

test('height changes retain the reading passage and zoom with stable classic scrollbars', async () => {
  await resizeReader(2200, 800);
  await page.addStyleTag({ content: '.pdf-viewport::-webkit-scrollbar { width: 16px; height: 16px; }' });
  await goTo(19);
  for (const zoom of [110, 120, 130, 140, 150, 160, 170, 180]) {
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText(`${zoom}%`);
  }
  await expect.poll(async () => {
    const geometry = await readerGeometry();
    return Math.abs(geometry.pageWidth / 816 - 1.8);
  }).toBeLessThan(0.002);
  const viewport = page.getByRole('region', { name: 'PDF page viewport' });
  await viewport.evaluate(root => { root.scrollTop = root.querySelector('canvas')!.getBoundingClientRect().height * 0.28; });
  await expect.poll(async () => (await review()).offset).toBeCloseTo(0.28, 2);
  const original = await readerGeometry();
  for (const size of [
    { width: 1440, height: 1200 }, { width: 1440, height: 1600 },
    { width: 1440, height: 480 }, { width: 1440, height: 1000 },
    { width: 1440, height: 700 }, { width: 620, height: 800 },
    { width: 620, height: 1200 }, { width: 620, height: 300 },
    { width: 1440, height: 700 },
  ]) {
    await resizeReader(size.width, size.height);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('19');
    await expect(page.getByLabel('PDF zoom', { exact: true })).toHaveText('180%');
    await expect.poll(async () => {
      const geometry = await readerGeometry();
      return Math.abs(geometry.pageWidth / 816 - 1.8);
    }).toBeLessThan(0.002);
    await expect.poll(async () => Math.abs((await readerGeometry()).passage - original.passage)).toBeLessThan(0.003);
    const stable = await viewport.evaluate(async root => {
      const canvas = root.querySelector('canvas')!;
      const initialHeight = root.getBoundingClientRect().height;
      for (let frame = 0; frame < 10; frame++) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        if (canvas.hidden || Math.abs(root.getBoundingClientRect().height - initialHeight) > 1) return false;
      }
      return true;
    });
    expect(stable).toBe(true);
    expect((await readerGeometry()).documentOverflow).toBeLessThanOrEqual(1);
  }
  await resizeReader(1440, 2300);
  await expect.poll(() => viewport.evaluate(root => root.getBoundingClientRect().height)).toBeGreaterThan(1800);
  await expect.poll(async () => {
    const expected = await viewport.evaluate((root, passage) => {
      const canvasHeight = root.querySelector('canvas')!.getBoundingClientRect().height;
      const padding = parseFloat(getComputedStyle(root).paddingTop);
      const offset = Math.min(passage * canvasHeight + padding, root.scrollHeight - root.clientHeight);
      return (offset - padding) / canvasHeight;
    }, original.passage);
    return Math.abs((await readerGeometry()).passage - expected);
  }).toBeLessThan(0.003);
});

test('only exact half-smaller-height displays qualify, not slivers or inactive/offscreen rendering', async () => {
  await expect(page.getByRole('img', { name: 'Supplied Code of Ethics, physical page 1', exact: true })).toBeVisible();
  // Render while a different real window owns OS focus, then position the page before reactivation.
  await desktop.evaluate(({ BrowserWindow }) => {
    const other = new BrowserWindow({ width: 300, height: 200 });
    void other.loadURL('about:blank');
    other.focus();
  });
  await expect.poll(() => desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('file:'))!.isFocused())).toBe(false);
  await goTo(2, false);
  expect((await review()).visitedPages).not.toContain(2);
  const dimensions = await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
    const page = root.querySelector('canvas')!;
    // A 400px reader and a 700+px page give a 200px boundary, independent of page percentage.
    (root as HTMLElement).style.height = '400px';
    (root as HTMLElement).style.minHeight = '400px';
    const spacer = document.createElement('div');
    spacer.style.height = '500px';
    spacer.style.flexShrink = '0';
    root.appendChild(spacer);
    page.style.height = '800px';
    root.scrollTop = page.offsetTop - (root as HTMLElement).offsetTop + page.getBoundingClientRect().height - 199;
    const rect = page.getBoundingClientRect();
    const viewport = root.getBoundingClientRect();
    return { height: rect.height, readerHeight: root.clientHeight, visible: Math.min(rect.bottom, viewport.bottom) - Math.max(rect.top, viewport.top + root.clientTop) };
  });
  expect(dimensions.height).toBeGreaterThan(400);
  expect(dimensions.readerHeight).toBe(400);
  expect(dimensions.visible).toBeCloseTo(199, 0);
  await activate();
  await page.waitForTimeout(250);
  expect((await review()).visitedPages).not.toContain(2);
  const boundary = await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
    const canvas = root.querySelector('canvas')!;
    const viewport = root.getBoundingClientRect();
    const rect = canvas.getBoundingClientRect();
    // The page bottom is just 199px below the top of the 400px reader.
    root.scrollTop += rect.bottom - (viewport.top + root.clientTop) - 200;
    return canvas.getBoundingClientRect().bottom - (viewport.top + root.clientTop);
  });
  expect(boundary).toBe(200);
  expect(await page.evaluate(() => document.hasFocus())).toBe(true);
  await expect.poll(async () => (await review()).visitedPages).toContain(2);
  const revision = (await review()).reviewRevision;
  await goTo(11);
  await expect.poll(async () => (await review()).visitedPages).toContain(11);
  await goTo(12);
  await expect.poll(async () => (await review()).visitedPages).toContain(12);
  await page.getByRole('button', { name: 'Reset Principle II: Competence and Integrity', exact: true }).click();
  await expect.poll(async () => (await review()).reviewRevision).toBe(revision + 1);
  expect((await review()).visitedPages).not.toContain(11);
  expect((await review()).visitedPages).not.toContain(12);
});

test('a page smaller than its viewport uses half the page height; hidden final pages unlock nothing', async () => {
  await expect(page.locator('canvas')).toBeVisible();
  await desktop.evaluate(({ BrowserWindow }) => {
    const reader = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('file:'))!;
    reader.hide();
  });
  await goTo(48, false);
  expect(await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(window => window.webContents.getURL().startsWith('file:'))!.isVisible())).toBe(false);
  expect((await review()).visitedPages).not.toContain(48);
  await expect(page.getByRole('button', { name: 'Open resources', exact: true })).toHaveCount(0);
  await goTo(4, false);
  const dimensions = await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
    const canvas = root.querySelector('canvas')!;
    (root as HTMLElement).style.height = '600px';
    (root as HTMLElement).style.minHeight = '600px';
    canvas.style.height = '400px';
    const spacer = document.createElement('div');
    spacer.style.height = '700px';
    spacer.style.flexShrink = '0';
    root.appendChild(spacer);
    root.scrollTop = canvas.offsetTop - (root as HTMLElement).offsetTop + 201;
    return { page: canvas.getBoundingClientRect().height, reader: root.clientHeight };
  });
  expect(dimensions).toEqual({ page: 400, reader: 600 });
  await activate();
  await page.waitForTimeout(200);
  expect((await review()).visitedPages).not.toContain(4);
  await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => { root.scrollTop -= 1; });
  await expect.poll(async () => (await review()).visitedPages).toContain(4);
  expect((await review()).visitedPages).not.toContain(48);
});

test('browser failure stays unchecked; explicit main-process launch and reset persist honestly', async () => {
  await goTo(48);
  await expect(page.getByRole('button', { name: 'Open resources', exact: true })).toBeVisible();
  await desktop.evaluate(({ shell }) => {
    shell.openExternal = async () => { throw new Error('Default browser association missing'); };
  });
  await page.getByRole('button', { name: 'Open resources', exact: true }).click();
  await expectActionFeedback(page, 'Default browser association missing');
  await dismissActionFeedback(page);
  expect((await review()).resourcesLaunchedAt).toBeNull();
  await desktop.evaluate(({ shell }) => {
    shell.openExternal = async (url: string) => {
      if (url !== 'https://www.ocswssw.org/registrants/continuing-competence-program/') throw new Error('Wrong resources URL');
    };
  });
  await page.getByRole('button', { name: 'Open resources', exact: true }).click();
  await expect(page.getByText('Default-browser launch recorded:', { exact: false })).toBeVisible();
  expect((await review()).resourcesLaunchedAt).not.toBeNull();
  const revision = (await review()).reviewRevision;
  await page.getByRole('button', { name: 'Reset resources action', exact: true }).click();
  await expect.poll(async () => (await review()).resourcesLaunchedAt).toBeNull();
  expect((await review()).reviewRevision).toBe(revision + 1);
  await desktop.close();
  await launch();
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  expect((await review()).resourcesLaunchedAt).toBeNull();
  expect((await review()).reviewRevision).toBe(revision + 1);
});

test('keyboard review navigation reflows narrowly and remembers the actual scroll position', async () => {
  await goTo(19);
  await expect.poll(async () => (await review()).visitedPages).toContain(19);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();
  const offset = await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => {
    root.scrollTop = 160;
    return root.scrollTop / root.querySelector('canvas')!.getBoundingClientRect().height;
  });
  await expect.poll(async () => (await review()).offset).toBeCloseTo(offset, 3);
  await page.getByRole('button', { name: 'All years', exact: true }).click();
  const persisted = await page.evaluate(async () => {
    const result = await window.swcc.getState();
    if (!result.ok) throw new Error(result.error.message);
    const state = await window.swcc.getReview(result.value.years[0].id);
    if (!state.ok) throw new Error(state.error.message);
    return state.value.offset;
  });
  expect(persisted).toBeCloseTo(offset, 3);
  await page.getByRole('button', { name: 'Open 2026', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Standards Review', exact: true }).click();
  await expect(page.locator('canvas')).toBeVisible();
  expect(await page.getByRole('region', { name: 'PDF page viewport' }).evaluate(root => root.scrollTop)).toBeCloseTo(160, 0);
  await page.setViewportSize({ width: 620, height: 800 });
  await page.getByRole('button', { name: 'Next PDF page', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('20');
  await expect(page.locator('canvas')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('failed review position writes report once and persist after retry', async () => {
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  const executable = createRequire(import.meta.url)('electron') as string;
  function failReview(failed: boolean) {
    const fixture = spawnSync(executable, ['tests/desktop/storage-fixture.mjs', resolve(root, 'dataset/database.sqlite'), failed ? 'review-position-fail' : 'review-position-repair'], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8',
    });
    if (fixture.status !== 0) throw new Error(fixture.stderr);
  }
  failReview(true);
  await goTo(2);
  try {
    const firstFailure = await expectActionFeedback(page, 'disk full');
    await expect(firstFailure.getByRole('alert')).toContainText('disk full');
    await dismissActionFeedback(page);
  } catch (failure) {
    failReview(false);
    throw failure;
  }
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Not saved');
  await expect(page.getByRole('button', { name: 'Retry review save', exact: true })).toBeVisible();
  expect((await review()).page).not.toBe(2);
  await page.getByRole('button', { name: 'All years', exact: true }).click();
  await expect(page.getByLabel('Physical PDF page', { exact: true })).toHaveValue('2');
  await expect(page.locator('.action-feedback-dialog')).toBeHidden();
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Not saved');
  await expect(page.locator('.action-feedback-dialog')).toBeHidden();
  expect(desktop.windows()).toHaveLength(1);
  await page.getByRole('button', { name: 'Retry review save', exact: true }).click();
  await expectActionFeedback(page, 'disk full');
  await dismissActionFeedback(page);
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Not saved');
  failReview(false);
  await page.getByRole('button', { name: 'Retry review save', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  await expect.poll(async () => (await review()).page).toBe(2);

  failReview(true);
  await goTo(3);
  try {
    await expectActionFeedback(page, 'disk full');
  } catch (failure) {
    failReview(false);
    throw failure;
  }
  await dismissActionFeedback(page);
  expect((await review()).page).not.toBe(3);
  failReview(false);
  await page.getByRole('button', { name: 'Retry review save', exact: true }).click();
  await expect.poll(async () => (await review()).page).toBe(3);

  await page.getByRole('button', { name: 'All years', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your year packages' })).toBeVisible();
});

test('an offscreen rendered page is not visited until the real reader scrolls into the window', async () => {
  await expect(page.locator('canvas')).toBeVisible();
  await desktop.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].hide();
  });
  await goTo(7, false);
  await page.locator('.pdf-reader').evaluate(reader => {
    (reader as HTMLElement).style.position = 'static';
    (reader as HTMLElement).style.marginTop = '1000px';
    window.scrollTo(0, 0);
  });
  await activate();
  await page.waitForTimeout(200);
  expect((await review()).visitedPages).not.toContain(7);
  await page.getByRole('region', { name: 'PDF page viewport' }).scrollIntoViewIfNeeded();
  await expect.poll(async () => (await review()).visitedPages).toContain(7);
});
