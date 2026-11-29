import electron from 'electron';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Sprout } from 'lucide-react';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, 'build/icons');

if (!process.versions.electron) {
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(electron, [fileURLToPath(import.meta.url)], {
    env: environment, stdio: 'inherit', timeout: 60_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Application icon generation failed (${result.status}).`);
} else {
  const { app, BrowserWindow } = electron;
  // Awaiting ready at module scope prevents Electron's ESM entry point from completing.
  app.whenReady().then(async () => {
    const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    try {
      await window.loadURL('about:blank');
      mkdirSync(output, { recursive: true });
      const sprout = renderToStaticMarkup(React.createElement(Sprout, { color: 'white', size: 672 }));
      const sources = {
        mac: `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect x="100" y="100" width="824" height="824" rx="184" fill="#526332"/><g transform="translate(176 176)">${sprout}</g></svg>`,
        win: `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect x="32" y="32" width="960" height="960" rx="200" fill="#526332"/><g transform="translate(176 176)">${sprout}</g></svg>`,
      };
      const render = async (svg, size) => {
        const png = await window.webContents.executeJavaScript(`(async () => {
        const image = new Image();
        image.src = ${JSON.stringify(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)};
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = ${size};
        canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size});
        return canvas.toDataURL('image/png').split(',')[1];
      })()`);
        return Buffer.from(png, 'base64');
      };
      const macChunks = [];
      for (const [size, type] of [
        [16, 'icp4'], [32, 'icp5'], [64, 'icp6'], [128, 'ic07'], [256, 'ic08'], [512, 'ic09'], [1024, 'ic10'],
        [32, 'ic11'], [64, 'ic12'], [256, 'ic13'], [512, 'ic14'],
      ]) {
        const png = await render(sources.mac, size);
        const header = Buffer.alloc(8);
        header.write(type);
        header.writeUInt32BE(png.length + 8, 4);
        macChunks.push(header, png);
        if (size === 1024) writeFileSync(join(output, 'app-mac.png'), png);
      }
      const icns = Buffer.concat(macChunks);
      const header = Buffer.alloc(8);
      header.write('icns');
      header.writeUInt32BE(icns.length + 8, 4);
      writeFileSync(join(output, 'app.icns'), Buffer.concat([header, icns]));

      const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
      const directory = Buffer.alloc(6 + sizes.length * 16);
      directory.writeUInt16LE(1, 2);
      directory.writeUInt16LE(sizes.length, 4);
      const images = [];
      let offset = directory.length;
      for (const [index, size] of sizes.entries()) {
        const png = await render(sources.win, size);
        const entry = 6 + index * 16;
        directory[entry] = directory[entry + 1] = size === 256 ? 0 : size;
        directory.writeUInt16LE(1, entry + 4);
        directory.writeUInt16LE(32, entry + 6);
        directory.writeUInt32LE(png.length, entry + 8);
        directory.writeUInt32LE(offset, entry + 12);
        offset += png.length;
        images.push(png);
      }
      writeFileSync(join(output, 'app.ico'), Buffer.concat([directory, ...images]));
      writeFileSync(join(output, 'app-win.png'), await render(sources.win, 1024));
      for (const [platform, svg] of Object.entries(sources)) writeFileSync(join(output, `app-${platform}.svg`), `${svg}\n`);
      writeFileSync(join(output, 'LICENSE'), readFileSync(join(root, 'node_modules/lucide-react/LICENSE')));
      console.log(`Generated native Sprout icons in ${output}`);
    } finally {
      window.destroy();
    }
    app.quit();
  }).catch(error => {
    console.error(error);
    app.exit(1);
  });
}
