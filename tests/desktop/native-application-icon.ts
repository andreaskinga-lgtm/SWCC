import { spawnSync } from 'node:child_process';

export function nativeApplicationIcon(path: string): {
  png: string; sizes: { size: number; olive: number; white: number; png: string }[];
} {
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
  if (process.platform !== 'win32') throw new Error('Native application icon lookup supports only macOS and Windows.');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Drawing
    function ConvertTo-Png([Drawing.Bitmap]$image) {
      $stream = New-Object IO.MemoryStream
      try {
        $image.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
        [Convert]::ToBase64String($stream.ToArray())
      } finally { $stream.Dispose() }
    }
    $icon = [Drawing.Icon]::ExtractAssociatedIcon($env:SWCC_NATIVE_ICON_PATH)
    if (-not $icon) { throw 'Windows shell returned no executable icon.' }
    $bitmap = $icon.ToBitmap()
    try {
      $sizes = @(16, 32 | ForEach-Object {
        $size = $_
        $scaled = [Drawing.Bitmap]::new($bitmap, $size, $size)
        try {
          $olive = 0; $white = 0
          for ($y = 0; $y -lt $size; $y++) { for ($x = 0; $x -lt $size; $x++) {
            $color = $scaled.GetPixel($x, $y)
            if ($color.A -gt 240 -and [Math]::Abs($color.R - 82) -lt 12 -and [Math]::Abs($color.G - 99) -lt 12 -and [Math]::Abs($color.B - 50) -lt 12) { $olive++ }
            if ($color.A -gt 240 -and $color.R -gt 235 -and $color.G -gt 235 -and $color.B -gt 235) { $white++ }
          } }
          @{ size = $size; olive = $olive / ($size * $size); white = $white / ($size * $size); png = (ConvertTo-Png $scaled) }
        } finally { $scaled.Dispose() }
      })
      @{ png = (ConvertTo-Png $bitmap); sizes = $sizes } | ConvertTo-Json -Depth 4 -Compress
    } finally { $bitmap.Dispose(); $icon.Dispose() }
  `], {
    encoding: 'utf8', timeout: 15_000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, SWCC_NATIVE_ICON_PATH: path },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Native application icon lookup failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}
