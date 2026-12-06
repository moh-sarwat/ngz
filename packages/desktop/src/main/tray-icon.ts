// The tray icon until NGZ has its real one (M5): a white check mark ("get it done") on a teal
// rounded square, the UI's accent. On macOS it is a template image (black, with the check cut
// out) so the menu bar tints it. Drawn here as raw pixels, so there is no image file to ship.
// No Electron here: index.ts turns the pixels into a nativeImage.

/** One colour, 0–255 per channel. */
interface Rgb {
  r: number;
  g: number;
  b: number;
}

const TEAL: Rgb = { r: 0x0f, g: 0x76, b: 0x6e };
const WHITE: Rgb = { r: 255, g: 255, b: 255 };

/** `colour`: teal with a white check. `template`: black, with the check left transparent. */
export type TrayIconStyle = "colour" | "template";

/** The check mark's corners, from 0 to 1 across the icon. */
const CHECK: ReadonlyArray<readonly [number, number]> = [
  [0.27, 0.52],
  [0.43, 0.68],
  [0.74, 0.35],
];
const CHECK_WIDTH = 0.12;
const CORNER = 0.22;
/** Samples per pixel along each side, for smooth edges. */
const SAMPLES = 4;

/**
 * The icon at `size` × `size` pixels, as BGRA bytes with premultiplied alpha, the layout
 * Electron's `nativeImage.createFromBitmap` takes.
 */
export function trayIconPixels(size: number, style: TrayIconStyle): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let square = 0;
      let check = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = (px + (sx + 0.5) / SAMPLES) / size;
          const y = (py + (sy + 0.5) / SAMPLES) / size;
          if (!insideRoundedSquare(x, y)) continue;
          square++;
          if (onCheck(x, y)) check++;
        }
      }
      const total = SAMPLES * SAMPLES;
      let alpha: number;
      let colour: Rgb;
      if (style === "template") {
        alpha = (square - check) / total;
        colour = { r: 0, g: 0, b: 0 };
      } else {
        alpha = square / total;
        colour = square === 0 ? TEAL : mix(TEAL, WHITE, check / square);
      }
      const at = (py * size + px) * 4;
      pixels[at] = Math.round(colour.b * alpha);
      pixels[at + 1] = Math.round(colour.g * alpha);
      pixels[at + 2] = Math.round(colour.r * alpha);
      pixels[at + 3] = Math.round(255 * alpha);
    }
  }
  return pixels;
}

function insideRoundedSquare(x: number, y: number): boolean {
  const dx = Math.max(CORNER - x, x - (1 - CORNER), 0);
  const dy = Math.max(CORNER - y, y - (1 - CORNER), 0);
  return dx * dx + dy * dy <= CORNER * CORNER;
}

function onCheck(x: number, y: number): boolean {
  for (let i = 1; i < CHECK.length; i++) {
    const a = CHECK[i - 1];
    const b = CHECK[i];
    if (a !== undefined && b !== undefined && distanceToSegment(x, y, a, b) <= CHECK_WIDTH / 2) {
      return true;
    }
  }
  return false;
}

function distanceToSegment(
  x: number,
  y: number,
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (ax + t * vx), y - (ay + t * vy));
}

function mix(a: Rgb, b: Rgb, amount: number): Rgb {
  return {
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  };
}
