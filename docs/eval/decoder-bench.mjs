// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0
//
// Evidence for docs/QR_DECODER.md. This script is NOT part of the app or its tests:
// the packages it compares (other than `qr`) are not dependencies of this project.
// Decoder comparison on synthetic camera-like frames (640x480).
// Not part of the app: run in a scratch folder with the candidates installed.
//   npm i qr zxing-wasm @nuintun/qrcode jsqr @zxing/library && node bench.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import encodeQR from 'qr';
import decodeQR from 'qr/decode.js';

const require = createRequire(import.meta.url);
const W = 640;
const H = 480;

// ---- deterministic random numbers -------------------------------------------------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
}

// ---- rendering ----------------------------------------------------------------------
function squareToQuad(q) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
}

function render(matrix, c, r) {
  const n = matrix.length; // includes the quiet zone
  const half = c.size / 2;
  const cos = Math.cos((c.rot * Math.PI) / 180);
  const sin = Math.sin((c.rot * Math.PI) / 180);
  // Perspective: shrink the top edge by `tilt`.
  const base = [
    [-half * (1 - c.tilt), -half * (1 - c.tilt * 0.5)],
    [half * (1 - c.tilt), -half * (1 - c.tilt * 0.5)],
    [half, half],
    [-half, half],
  ];
  const quad = [];
  for (const [x, y] of base) quad.push(W / 2 + c.dx + x * cos - y * sin, H / 2 + c.dy + x * sin + y * cos);
  const inv = invert3(squareToQuad(quad));
  const lum = new Float32Array(W * H);
  const SS = 3;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let acc = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          const w = inv[6] * px + inv[7] * py + inv[8];
          const u = (inv[0] * px + inv[1] * py + inv[2]) / w;
          const v = (inv[3] * px + inv[4] * py + inv[5]) / w;
          if (u >= 0 && u < 1 && v >= 0 && v < 1) acc += matrix[Math.floor(v * n)][Math.floor(u * n)] ? c.dark : c.light;
          else acc += 110 + 40 * Math.sin(px / 23) * Math.cos(py / 31); // soft background texture
        }
      }
      lum[y * W + x] = acc / (SS * SS);
    }
  }
  let out = lum;
  if (c.blur > 0) out = blur(out, c.blur);
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let v = out[y * W + x];
      if (c.gradient > 0) v *= 1 - c.gradient * (x / W); // uneven lighting
      if (c.noise > 0) v += gauss(r) * c.noise;
      if (c.invert) v = 255 - v;
      const o = (y * W + x) * 4;
      rgba[o] = rgba[o + 1] = rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}

function blur(src, sigma) {
  const radius = Math.ceil(sigma * 3);
  const k = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let a = 0;
      for (let i = -radius; i <= radius; i++) a += src[y * W + Math.min(W - 1, Math.max(0, x + i))] * k[i + radius];
      tmp[y * W + x] = a / sum;
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let a = 0;
      for (let i = -radius; i <= radius; i++) a += tmp[Math.min(H - 1, Math.max(0, y + i)) * W + x] * k[i + radius];
      dst[y * W + x] = a / sum;
    }
  return dst;
}

// ---- decoders -----------------------------------------------------------------------
const decoders = {};
decoders['qr (default)'] = (img) => decodeQR(img);
decoders['qr (effort: Infinity)'] = (img) => decodeQR(img, { effort: Infinity, timeLimit: Infinity });

const jsQR = require('jsqr');
decoders['jsqr'] = (img) => {
  const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  if (!r) throw new Error('none');
  return r.data;
};

const nu = await import('@nuintun/qrcode');
decoders['@nuintun/qrcode'] = (img) => {
  const luminances = nu.grayscale(img);
  const binarized = nu.binarize(luminances, img.width, img.height);
  const detector = new nu.Detector();
  const decoder = new nu.Decoder();
  const detected = detector.detect(binarized);
  let current = detected.next();
  while (!current.done) {
    let ok = false;
    try {
      const decoded = decoder.decode(current.value.matrix);
      ok = true;
      return decoded.content;
    } catch {
      /* next candidate */
    }
    current = detected.next(ok);
  }
  throw new Error('none');
};

const zx = require('@zxing/library');
decoders['@zxing/library'] = (img) => {
  const lum = new Uint8ClampedArray(img.width * img.height);
  for (let i = 0; i < lum.length; i++) lum[i] = img.data[i * 4];
  const bitmap = new zx.BinaryBitmap(new zx.HybridBinarizer(new zx.RGBLuminanceSource(lum, img.width, img.height)));
  const hints = new Map([[zx.DecodeHintType.TRY_HARDER, true]]);
  return new zx.QRCodeReader().decode(bitmap, hints).getText();
};

const zw = await import('zxing-wasm/reader');
zw.prepareZXingModule({ overrides: { wasmBinary: readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm')) }, fireImmediately: true });
globalThis.ImageData ??= class ImageData {
  constructor(data, width, height) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
};
const zwRead = async (img, opts) => {
  const r = await zw.readBarcodes(new ImageData(img.data, img.width, img.height), { formats: ['QRCode'], ...opts });
  if (!r.length || !r[0].text) throw new Error('none');
  return r[0].text;
};
decoders['zxing-wasm (tryHarder)'] = (img) => zwRead(img, { tryHarder: true, tryInvert: true, tryRotate: true });
decoders['zxing-wasm (fast)'] = (img) => zwRead(img, { tryHarder: false, tryInvert: true, tryRotate: false, tryDownscale: false });

// ---- test set -----------------------------------------------------------------------
const payloads = {
  'short link (v2)': 'https://example.com/a',
  'device link (~130 chars)': 'sgnl://linkdevice?uuid=0f8fad5b-d9cb-469f-a165-70867728950e&pub_key=BQXm5Tn0N1gk3w2lQ7Rk9v0p4ZxYcVbNmAsDfGhJkLqW&capabilities=backup4',
  'long code (~235 chars)': `2@${'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'.repeat(2)},${'QwErTyUiOpAsDfGhJkLzXcVbNm12'.repeat(2)}==,${'ZxCvBnMaSdFgHjKlQwErTyUiOp34'.repeat(2)}==,${'mNbVcXzLkJhGfDsA'.repeat(2)}`,
};
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const CASES = 120;
const r = rng(20261126);
const results = {};
const groups = {};
for (const name of Object.keys(decoders)) results[name] = { ok: 0, wrong: 0, ms: 0, n: 0, byPayload: {}, byGroup: {} };

for (const [pname, text] of Object.entries(payloads)) {
  const matrix = encodeQR(text, 'raw', { ecc: 'medium', border: 4 });
  for (let i = 0; i < CASES; i++) {
    const c = {
      size: pick(r, [130, 180, 240, 320, 400]),
      rot: pick(r, [0, 0, 5, 12, 25, 45, 90, 180]),
      tilt: pick(r, [0, 0, 0.1, 0.2, 0.3]),
      blur: pick(r, [0, 0, 0.7, 1.2, 1.8, 2.5]),
      noise: pick(r, [0, 0, 8, 16, 28]),
      gradient: pick(r, [0, 0, 0.4, 0.7]),
      invert: r() < 0.06,
      dark: pick(r, [20, 40, 70]),
      light: pick(r, [235, 200, 160]),
      dx: Math.round((r() - 0.5) * 80),
      dy: Math.round((r() - 0.5) * 40),
    };
    const modulePx = c.size / matrix.length;
    const group = c.invert ? 'inverted' : modulePx < 2.5 ? 'tiny modules (<2.5 px)' : c.blur >= 1.8 ? 'heavy blur' : c.tilt >= 0.2 ? 'strong tilt' : c.noise >= 16 || c.gradient >= 0.7 || c.light - c.dark < 100 ? 'noise / bad light' : 'easy';
    groups[group] = (groups[group] ?? 0) + 1;
    const img = { width: W, height: H, data: render(matrix, c, r) };
    for (const [name, fn] of Object.entries(decoders)) {
      const res = results[name];
      const t0 = performance.now();
      let out;
      try {
        out = await fn({ width: W, height: H, data: new Uint8ClampedArray(img.data) });
      } catch {
        out = undefined;
      }
      res.ms += performance.now() - t0;
      res.n++;
      const ok = out === text;
      if (ok) res.ok++;
      else if (out !== undefined) res.wrong++;
      res.byPayload[pname] = (res.byPayload[pname] ?? 0) + (ok ? 1 : 0);
      res.byGroup[group] = (res.byGroup[group] ?? 0) + (ok ? 1 : 0);
    }
  }
}

const pct = (a, b) => `${((100 * a) / b).toFixed(0)}%`;
console.log(`frames: ${CASES * Object.keys(payloads).length} (640x480), groups:`, groups);
for (const [name, res] of Object.entries(results)) {
  console.log(`\n${name}: decoded ${res.ok}/${res.n} (${pct(res.ok, res.n)}), wrong text ${res.wrong}, mean ${(res.ms / res.n).toFixed(1)} ms/frame`);
  console.log('  by payload:', Object.entries(res.byPayload).map(([k, v]) => `${k} ${pct(v, CASES)}`).join(' | '));
  console.log('  by condition:', Object.entries(res.byGroup).map(([k, v]) => `${k} ${pct(v, groups[k])}`).join(' | '));
}
