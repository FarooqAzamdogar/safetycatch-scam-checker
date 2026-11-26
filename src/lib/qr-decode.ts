// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// The bundled fallback QR decoder (the pure-JavaScript `qr` package) and the
// strategy around it. Used when the browser has no built-in BarcodeDetector
// (iPhone, Firefox, most desktop browsers) and as a second try for pictures.
//
// This file has no DOM code so it can be tested in Node. The browser part
// (drawing a picture or a camera frame onto a canvas) lives in src/app/scanner.
// See docs/QR_DECODER.md for why this decoder was chosen.

import decodeQR, { decodeQRBatch } from 'qr/decode.js';

import { MAX_CODES } from './still-plan.ts';

export { type Attempt, MAX_ATTEMPTS, MAX_CODES, MAX_SIDE, MIN_SIDE, planStillAttempts } from './still-plan.ts';

/** Raw pixels in the shape of a canvas `ImageData` (RGBA, 4 bytes per pixel). */
export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** Time one attempt may spend on optional retries (milliseconds). */
const STILL_TIME_LIMIT_MS = 400;
/** Largest bitmap accepted (pixels). */
const MAX_PIXELS = 16_000_000;

function usable(img: Rgba): boolean {
  return (
    Number.isInteger(img.width) &&
    Number.isInteger(img.height) &&
    img.width > 0 &&
    img.height > 0 &&
    img.width * img.height <= MAX_PIXELS &&
    img.data.length >= img.width * img.height * 4
  );
}

/** A copy of the picture with every colour inverted (for light-on-dark codes). */
export function invertPixels(img: Rgba): Rgba {
  const data = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - (img.data[i] ?? 0);
    data[i + 1] = 255 - (img.data[i + 1] ?? 0);
    data[i + 2] = 255 - (img.data[i + 2] ?? 0);
    data[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

/**
 * Decode one camera frame. Fast: it uses the library's own time budget (one
 * 60-FPS frame). Returns null when no code was read; the caller simply tries
 * the next frame.
 */
export function decodeFrame(img: Rgba): string | null {
  if (!usable(img)) return null;
  try {
    const text = decodeQR(img);
    return typeof text === 'string' ? text : null;
  } catch {
    return null;
  }
}

async function allCodes(img: Rgba): Promise<string[]> {
  try {
    const results = await decodeQRBatch([img], { effort: Infinity, timeLimit: STILL_TIME_LIMIT_MS });
    const codes: string[] = [];
    for (const r of results[0] ?? []) {
      if (typeof r === 'string' && !codes.includes(r)) codes.push(r);
      if (codes.length >= MAX_CODES) break;
    }
    return codes;
  } catch {
    return [];
  }
}

/**
 * Decode every QR code in the pixels of a still picture (one attempt of
 * {@link planStillAttempts}). Tries harder than {@link decodeFrame} and, when
 * nothing is found, tries once more with inverted colours.
 */
export async function decodeStillPixels(img: Rgba): Promise<string[]> {
  if (!usable(img)) return [];
  const codes = await allCodes(img);
  return codes.length > 0 ? codes : allCodes(invertPixels(img));
}
