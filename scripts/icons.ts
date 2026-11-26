// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Draws the app icon (a shield with a check mark on a teal tile) and encodes
// it as PNG, so no image files are checked in or copied from anywhere.
// The same shapes are written as SVG. Pure Node, no dependencies.

import { encodePng } from './png.ts';

type Rgb = readonly [number, number, number];
type Point = readonly [number, number];

const BRAND: Rgb = [0x0b, 0x5d, 0x5b];
const WHITE: Rgb = [255, 255, 255];

/** Shield outline in a 100 x 100 box. */
const SHIELD: readonly Point[] = [[50, 15], [79, 26], [79, 51], [72, 68], [50, 86], [28, 68], [21, 51], [21, 26]];
/** Check mark: three points joined by thick round strokes. */
const CHECK: readonly Point[] = [[36, 51], [46, 62], [65, 39]];
const CHECK_WIDTH = 9;

export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" rx="22" fill="#0b5d5b"/>
<polygon points="${SHIELD.map((p) => p.join(',')).join(' ')}" fill="#ffffff"/>
<polyline points="${CHECK.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#0b5d5b" stroke-width="${CHECK_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

function insidePolygon(x: number, y: number, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i] as Point;
    const [xj, yj] = polygon[j] as Point;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToSegment(x: number, y: number, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}

function insideRoundedSquare(x: number, y: number, radius: number): boolean {
  const cx = Math.min(Math.max(x, radius), 100 - radius);
  const cy = Math.min(Math.max(y, radius), 100 - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius;
}

/** Colour of the icon at a point of the 100 x 100 box; null is transparent. */
function sample(x: number, y: number, maskable: boolean): Rgb | null {
  if (!maskable && !insideRoundedSquare(x, y, 22)) return null;
  // Maskable icons fill the whole square and keep the drawing in the central safe zone.
  const k = maskable ? 0.72 : 1;
  const px = (x - 50) / k + 50;
  const py = (y - 50) / k + 50;
  if (!insidePolygon(px, py, SHIELD)) return BRAND;
  const onCheck = distanceToSegment(px, py, CHECK[0] as Point, CHECK[1] as Point) <= CHECK_WIDTH / 2 || distanceToSegment(px, py, CHECK[1] as Point, CHECK[2] as Point) <= CHECK_WIDTH / 2;
  return onCheck ? BRAND : WHITE;
}

/** Render the icon as a square PNG with 4 x 4 samples per pixel for smooth edges. */
export function renderIcon(size: number, maskable: boolean): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const ss = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let covered = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = sample(((px + (sx + 0.5) / ss) / size) * 100, ((py + (sy + 0.5) / ss) / size) * 100, maskable);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            covered++;
          }
        }
      }
      const o = (py * size + px) * 4;
      if (covered > 0) {
        rgba[o] = Math.round(r / covered);
        rgba[o + 1] = Math.round(g / covered);
        rgba[o + 2] = Math.round(b / covered);
      }
      rgba[o + 3] = Math.round((covered / (ss * ss)) * 255);
    }
  }
  return encodePng(size, size, rgba);
}
