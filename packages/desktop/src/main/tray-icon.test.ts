import { describe, expect, it } from "vitest";
import { trayIconPixels } from "./tray-icon.js";

/** [b, g, r, a] of one pixel. */
function pixel(pixels: Buffer, size: number, x: number, y: number): number[] {
  const at = (y * size + x) * 4;
  return [...pixels.subarray(at, at + 4)];
}

describe("trayIconPixels", () => {
  for (const size of [16, 32]) {
    it(`draws ${size} px: clear corners, a teal square and a white check`, () => {
      const icon = trayIconPixels(size, "colour");
      expect(icon.length).toBe(size * size * 4);
      expect(pixel(icon, size, 0, 0)).toEqual([0, 0, 0, 0]);
      expect(pixel(icon, size, size - 1, size - 1)).toEqual([0, 0, 0, 0]);
      // Near the top edge, away from the check: solid teal (#0f766e).
      expect(pixel(icon, size, Math.floor(size / 2), 1)).toEqual([0x6e, 0x76, 0x0f, 255]);
      // The check's bottom corner.
      const [b, g, r, a] = pixel(icon, size, Math.floor(size * 0.43), Math.floor(size * 0.66));
      expect(a).toBe(255);
      expect(Math.min(b ?? 0, g ?? 0, r ?? 0)).toBeGreaterThan(200);
    });
  }

  it("cuts the check out of a black square for the macOS menu bar", () => {
    const size = 32;
    const icon = trayIconPixels(size, "template");
    expect(pixel(icon, size, 16, 1)).toEqual([0, 0, 0, 255]);
    expect(pixel(icon, size, Math.floor(size * 0.43), Math.floor(size * 0.66))[3]).toBeLessThan(40);
    for (let at = 0; at < icon.length; at += 4) {
      expect(icon[at] ?? 0).toBe(0);
    }
  });
});
