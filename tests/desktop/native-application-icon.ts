import type { ElectronApplication } from '@playwright/test';
import { spawnSync } from 'node:child_process';

export async function nativeApplicationIcon(desktop: ElectronApplication | undefined, path: string): Promise<{
  png: string; sizes: { size: number; olive: number; white: number; png: string }[];
}> {
  if (process.platform === 'darwin') {
    // Electron 38's getFileIcon crashes on this macOS host; use NSWorkspace directly.
    const result = spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `
      ObjC.import('AppKit');
      const icon = $.NSWorkspace.sharedWorkspace.iconForFile($(${JSON.stringify(path)}));
      const bitmap = $.NSBitmapImageRep.imageRepWithData(icon.TIFFRepresentation);
      const png = bitmap.representationUsingTypeProperties($.NSPNGFileType, $());
      const sizes = [16, 32].map(size => {
        const scaled = $.NSImage.alloc.initWithSize($.NSMakeSize(size, size));
        scaled.lockFocus;
        icon.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, size, size), $.NSZeroRect, $.NSCompositingOperationCopy, 1);
        const pixels = $.NSBitmapImageRep.alloc.initWithFocusedViewRect($.NSMakeRect(0, 0, size, size));
        scaled.unlockFocus;
        const width = Number(pixels.pixelsWide), height = Number(pixels.pixelsHigh);
        let olive = 0, white = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const color = pixels.colorAtXY(x, y).colorUsingColorSpace($.NSColorSpace.deviceRGBColorSpace);
          const red = color.redComponent * 255, green = color.greenComponent * 255, blue = color.blueComponent * 255;
          // macOS 26 applies system bevel/lighting to legacy application icons.
          if (color.alphaComponent * 255 > 240 && red > 55 && red < 125 && green > red + 8 && green < 145 && blue < red - 20) olive++;
          if (color.alphaComponent * 255 > 240 && red > 190 && green > 190 && blue > 190 && Math.max(red, green, blue) - Math.min(red, green, blue) < 30) white++;
        }
        const smallPng = pixels.representationUsingTypeProperties($.NSPNGFileType, $());
        return { size, olive: olive / (width * height), white: white / (width * height),
          png: ObjC.unwrap(smallPng.base64EncodedStringWithOptions(0)) };
      });
      JSON.stringify({ png: ObjC.unwrap(png.base64EncodedStringWithOptions(0)), sizes });
    `], { encoding: 'utf8', timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Native application icon lookup failed: ${result.stderr}`);
    return JSON.parse(result.stdout);
  }
  if (!desktop) throw new Error('Windows native icon lookup requires a running Electron observer.');
  return desktop.evaluate(async ({ app }, path) => {
    const image = await app.getFileIcon(path, { size: 'large' });
    if (image.isEmpty()) throw new Error('The OS returned an empty application icon.');
    const sizes = [16, 32].map(size => {
      const scaled = image.resize({ width: size, height: size });
      const pixels = scaled.toBitmap();
      let olive = 0;
      let white = 0;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        const [blue, green, red, alpha] = pixels.subarray(offset, offset + 4);
        if (alpha > 240 && Math.abs(red - 82) < 12 && Math.abs(green - 99) < 12 && Math.abs(blue - 50) < 12) olive++;
        if (alpha > 240 && red > 235 && green > 235 && blue > 235) white++;
      }
      return { size, olive: olive / (pixels.length / 4), white: white / (pixels.length / 4),
        png: scaled.toPNG().toString('base64') };
    });
    return { png: image.toPNG().toString('base64'), sizes };
  }, path);
}
