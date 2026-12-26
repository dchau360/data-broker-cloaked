import { type NativeImage, nativeImage } from 'electron';

const SIZE = 18;
/** Samples per pixel edge, for smooth edges. */
const SAMPLES = 4;

/** Whether a point in the unit square is inside the shield, which has a keyhole cut out. */
function isInside(x: number, y: number): boolean {
  const dx = Math.abs(x - 0.5);
  const top = 0.08 + 0.1 * (dx / 0.38) ** 2;
  const halfWidth = y < 0.5 ? 0.38 : 0.38 * Math.sqrt(Math.max(0, 1 - ((y - 0.5) / 0.44) ** 2));
  const inShield = y >= top && dx <= halfWidth;
  const inKeyhole = Math.hypot(dx, y - 0.42) < 0.11 || (dx < 0.05 && y >= 0.42 && y < 0.68);
  return inShield && !inKeyhole;
}

function drawBitmap(size: number, [r, g, b]: [number, number, number]): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hits = 0;
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const sx = (x + ((i % SAMPLES) + 0.5) / SAMPLES) / size;
        const sy = (y + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) / size;
        if (isInside(sx, sy)) hits++;
      }
      const alpha = hits / (SAMPLES * SAMPLES);
      // Premultiplied BGRA.
      pixels.set([b * alpha, g * alpha, r * alpha, 255 * alpha].map(Math.round), (y * size + x) * 4);
    }
  }
  return pixels;
}

/** Draws the tray icon in code, so that it does not depend on an image file. */
export function createTrayIcon(): NativeImage {
  const isMac = process.platform === 'darwin';
  // macOS recolors template images; elsewhere use a color that shows on light and dark panels.
  const color: [number, number, number] = isMac ? [0, 0, 0] : [139, 92, 246];
  const icon = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const size = SIZE * scaleFactor;
    icon.addRepresentation({
      scaleFactor,
      width: size,
      height: size,
      buffer: nativeImage
        .createFromBitmap(drawBitmap(size, color), { width: size, height: size })
        .toPNG(),
    });
  }
  icon.setTemplateImage(isMac);
  return icon;
}
