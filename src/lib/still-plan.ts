// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// How a still picture is searched for a QR code. Kept apart from the decoder
// so that the page (which only draws the pieces) does not load the decoder,
// which runs in the background worker.

/** Longest side, in pixels, of a bitmap handed to the decoder (keeps memory low on cheap phones). */
export const MAX_SIDE = 1600;
/** Small pictures are enlarged until their longest side is at least this. */
export const MIN_SIDE = 600;
/** Most attempts made on one still picture. */
export const MAX_ATTEMPTS = 10;
/** At most this many codes are reported from one picture. */
export const MAX_CODES = 5;

/**
 * One way of looking at a still picture: cut the rectangle (sx, sy, sw, sh)
 * out of the picture and draw it at dw x dh.
 */
export interface Attempt {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dw: number;
  dh: number;
  /** Smooth while shrinking; keep hard edges while enlarging. */
  smooth: boolean;
}

function fit(sw: number, sh: number): { dw: number; dh: number; smooth: boolean } {
  const long = Math.max(sw, sh);
  let scale = 1;
  if (long > MAX_SIDE) scale = MAX_SIDE / long;
  else if (long < MIN_SIDE) scale = Math.min(8, Math.ceil(MIN_SIDE / long));
  return { dw: Math.max(1, Math.round(sw * scale)), dh: Math.max(1, Math.round(sh * scale)), smooth: scale < 1 };
}

/**
 * Plan how to search a still picture for a QR code.
 *  1. The whole picture, shrunk to at most {@link MAX_SIDE} (or enlarged when tiny:
 *     a code drawn at one pixel per module cannot be found without enlarging).
 *  2. For big photos, nine overlapping half-size pieces, so that a small code
 *     that vanished when the photo was shrunk is seen at higher resolution.
 */
export function planStillAttempts(width: number, height: number): Attempt[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return [];
  const w = Math.floor(width);
  const h = Math.floor(height);
  const out: Attempt[] = [{ sx: 0, sy: 0, sw: w, sh: h, ...fit(w, h) }];
  if (Math.max(w, h) > MAX_SIDE) {
    const tw = Math.ceil(w / 2);
    const th = Math.ceil(h / 2);
    for (const fy of [0, 0.5, 1]) {
      for (const fx of [0, 0.5, 1]) {
        out.push({ sx: Math.round((w - tw) * fx), sy: Math.round((h - th) * fy), sw: tw, sh: th, ...fit(tw, th) });
      }
    }
  }
  return out.slice(0, MAX_ATTEMPTS);
}
