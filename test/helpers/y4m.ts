// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Writes a tiny uncompressed video file (YUV4MPEG2) from one picture. Chrome
// can play such a file as a fake camera (--use-file-for-fake-video-capture),
// which lets the smoke test exercise real camera scanning without a camera.

import type { Picture } from './qr-encode.ts';

/** Encode `frames` identical frames of a greyscale picture. Width and height must be even. */
export function encodeY4m(picture: Picture, frames = 3, fps = 10): Uint8Array {
  const { width, height } = picture;
  if (width % 2 !== 0 || height % 2 !== 0) throw new RangeError('width and height must be even');
  const header = new TextEncoder().encode(`YUV4MPEG2 W${width} H${height} F${fps}:1 Ip A1:1 C420jpeg\n`);
  const marker = new TextEncoder().encode('FRAME\n');
  const luma = new Uint8Array(width * height);
  for (let i = 0; i < luma.length; i++) {
    const o = i * 4;
    luma[i] = Math.round(0.299 * (picture.data[o] ?? 0) + 0.587 * (picture.data[o + 1] ?? 0) + 0.114 * (picture.data[o + 2] ?? 0));
  }
  const chroma = new Uint8Array((width / 2) * (height / 2)).fill(128); // no colour
  const frameSize = marker.length + luma.length + chroma.length * 2;
  const out = new Uint8Array(header.length + frameSize * frames);
  out.set(header, 0);
  let offset = header.length;
  for (let f = 0; f < frames; f++) {
    out.set(marker, offset);
    out.set(luma, offset + marker.length);
    out.set(chroma, offset + marker.length + luma.length);
    out.set(chroma, offset + marker.length + luma.length + chroma.length);
    offset += frameSize;
  }
  return out;
}
