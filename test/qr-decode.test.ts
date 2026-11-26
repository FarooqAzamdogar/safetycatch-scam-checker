// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// The test-only QR encoder, the bundled fallback decoder and the strategy
// around it, and the worker's request handler (pixels in, result out).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import libraryEncode from 'qr';
import { handleRequest, initialState, pickRiskiest, warmEngine, type WorkerRequest } from '../src/lib/protocol.ts';
import { checkQr } from '../src/lib/check.ts';
import { type Attempt, decodeFrame, decodeStillPixels, invertPixels, MAX_ATTEMPTS, MAX_SIDE, MIN_SIDE, planStillAttempts, type Rgba } from '../src/lib/qr-decode.ts';
import { blank, dataCodewords, encodeQr, paste, type Picture, renderQr } from './helpers/qr-encode.ts';
import { EN, QR } from './helpers/samples.ts';

/** What a canvas `drawImage(picture, sx, sy, sw, sh, 0, 0, dw, dh)` would give (nearest neighbour). */
function applyAttempt(p: Picture, a: Attempt): Rgba {
  const data = new Uint8ClampedArray(a.dw * a.dh * 4);
  for (let y = 0; y < a.dh; y++) {
    const sy = Math.min(p.height - 1, a.sy + Math.floor((y * a.sh) / a.dh));
    for (let x = 0; x < a.dw; x++) {
      const sx = Math.min(p.width - 1, a.sx + Math.floor((x * a.sw) / a.dw));
      const s = (sy * p.width + sx) * 4;
      const d = (y * a.dw + x) * 4;
      data[d] = p.data[s] ?? 0;
      data[d + 1] = p.data[s + 1] ?? 0;
      data[d + 2] = p.data[s + 2] ?? 0;
      data[d + 3] = 255;
    }
  }
  return { width: a.dw, height: a.dh, data };
}

/** Run the whole still-picture strategy the way the browser code does. */
async function decodePicture(p: Picture): Promise<{ codes: string[]; attempts: number }> {
  let attempts = 0;
  for (const attempt of planStillAttempts(p.width, p.height)) {
    attempts++;
    const codes = await decodeStillPixels(applyAttempt(p, attempt));
    if (codes.length > 0) return { codes, attempts };
  }
  return { codes: [], attempts };
}

const pixels = (p: Picture): ArrayBuffer => p.data.buffer.slice(0) as ArrayBuffer;

describe('test QR encoder (not shipped)', () => {
  test('chooses the smallest version that fits', () => {
    assert.equal(encodeQr('hi').version, 1);
    assert.equal(encodeQr('a'.repeat(14)).version, 1);
    assert.equal(encodeQr('a'.repeat(15)).version, 2);
    assert.equal(encodeQr(QR.signal).size, encodeQr(QR.signal).version * 4 + 17);
    assert.throws(() => encodeQr('a'.repeat(3000)), RangeError);
  });

  test('matches an independent encoder bit for bit, for every version and both levels', () => {
    for (const ecc of ['L', 'M'] as const) {
      for (let version = 1; version <= 40; version++) {
        const text = 'A/b?c=1&d='.repeat(400).slice(0, dataCodewords(version, ecc) - 3);
        const ours = encodeQr(text, { ecc, minVersion: version });
        assert.equal(ours.version, version);
        const theirs = libraryEncode(text, 'raw', { ecc: ecc === 'L' ? 'low' : 'medium', version, mask: ours.mask, encoding: 'byte', border: 2 });
        for (let y = 0; y < ours.size; y++) {
          for (let x = 0; x < ours.size; x++) {
            if (theirs[y + 2]?.[x + 2] !== ours.modules[y]?.[x]) assert.fail(`module (${x},${y}) differs at version ${version} level ${ecc}`);
          }
        }
      }
    }
  });

  test('a forced mask is used and a chosen mask is one of the eight', () => {
    assert.equal(encodeQr('hello', { mask: 5 }).mask, 5);
    const chosen = encodeQr('hello').mask;
    assert.ok(chosen >= 0 && chosen <= 7);
  });

  test('renders with a quiet zone at the requested scale', () => {
    const qr = encodeQr('hi');
    const pic = renderQr(qr, { scale: 3, border: 4 });
    assert.equal(pic.width, (21 + 8) * 3);
    assert.equal(pic.data[0], 255, 'the corner is part of the light quiet zone');
    assert.equal(pic.data[(4 * 3 * pic.width + 4 * 3) * 4], 0, 'the first module of a finder pattern is dark');
  });
});

describe('fallback decoder', () => {
  test('reads codes of many sizes written by the test encoder', async () => {
    for (const version of [1, 2, 5, 7, 10, 14, 20, 27, 32, 40]) {
      const text = `https://example.com/${'p'.repeat(3000)}`.slice(0, dataCodewords(version, 'M') - 3);
      const qr = encodeQr(text, { minVersion: version });
      assert.equal(qr.version, version);
      assert.deepEqual(await decodeStillPixels(renderQr(qr, { scale: 4 })), [text], `version ${version}`);
    }
  });

  test('reads non-Latin text (UTF-8)', async () => {
    const text = 'مرحبا — नमस्ते — ¿qué tal? 👋';
    assert.deepEqual(await decodeStillPixels(renderQr(encodeQr(text), { scale: 5 })), [text]);
  });

  test('reads a camera frame quickly and returns null when there is no code', () => {
    const frame = blank(640, 480, 200);
    paste(frame, renderQr(encodeQr(QR.signal), { scale: 5 }), 150, 60);
    assert.equal(decodeFrame(frame), QR.signal);
    assert.equal(decodeFrame(blank(640, 480, 128)), null);
  });

  test('reads light-on-dark (inverted) codes', async () => {
    const pic = renderQr(encodeQr(QR.plainUrl), { scale: 6, dark: 245, light: 15 });
    assert.deepEqual(await decodeStillPixels(pic), [QR.plainUrl]);
    const again = invertPixels(invertPixels(pic));
    assert.deepEqual([...again.data.subarray(0, 8)], [...pic.data.subarray(0, 8)]);
  });

  test('reads low-contrast codes', async () => {
    const pic = renderQr(encodeQr(QR.plainUrl), { scale: 6, dark: 90, light: 170 });
    assert.deepEqual(await decodeStillPixels(pic), [QR.plainUrl]);
  });

  test('finds every code in a picture', async () => {
    const page = blank(900, 500);
    paste(page, renderQr(encodeQr(QR.plainUrl), { scale: 5 }), 20, 40);
    paste(page, renderQr(encodeQr(QR.signal), { scale: 5 }), 420, 40);
    assert.deepEqual((await decodeStillPixels(page)).sort(), [QR.plainUrl, QR.signal].sort());
  });

  test('returns nothing, without throwing, for pictures without a code or with bad sizes', async () => {
    const noise = blank(300, 300);
    let seed = 7;
    for (let i = 0; i < noise.data.length; i += 4) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const v = seed & 0xff;
      noise.data[i] = noise.data[i + 1] = noise.data[i + 2] = v;
    }
    assert.deepEqual(await decodeStillPixels(noise), []);
    assert.deepEqual(await decodeStillPixels(blank(200, 200)), []);
    for (const bad of [{ width: 0, height: 0, data: new Uint8ClampedArray(0) }, { width: 10, height: 10, data: new Uint8ClampedArray(8) }, { width: -5, height: 3, data: new Uint8ClampedArray(60) }, { width: 1.5, height: 2, data: new Uint8ClampedArray(12) }, { width: 100_000, height: 100_000, data: new Uint8ClampedArray(4) }]) {
      assert.deepEqual(await decodeStillPixels(bad), []);
      assert.equal(decodeFrame(bad), null);
    }
  });
});

describe('strategy for still pictures', () => {
  test('a normal picture is tried whole, at its own size', () => {
    assert.deepEqual(planStillAttempts(1000, 800), [{ sx: 0, sy: 0, sw: 1000, sh: 800, dw: 1000, dh: 800, smooth: false }]);
  });

  test('a tiny picture is enlarged with hard edges', () => {
    const [a] = planStillAttempts(29, 29);
    assert.ok((a?.dw ?? 0) >= 200 && a?.smooth === false);
    const [b] = planStillAttempts(300, 200);
    assert.deepEqual([b?.dw, b?.dh], [600, 400]);
    assert.ok(MIN_SIDE <= MAX_SIDE);
  });

  test('a big photo is shrunk, then searched again in nine overlapping pieces', () => {
    const plan = planStillAttempts(4032, 3024);
    assert.equal(plan.length, MAX_ATTEMPTS);
    assert.deepEqual([plan[0]?.dw, plan[0]?.dh, plan[0]?.smooth], [1600, 1200, true]);
    for (const a of plan) {
      assert.ok(a.dw <= MAX_SIDE && a.dh <= MAX_SIDE, 'never more than the memory cap');
      assert.ok(a.sx >= 0 && a.sy >= 0 && a.sx + a.sw <= 4032 && a.sy + a.sh <= 3024, 'inside the picture');
    }
    const covered = new Set(plan.slice(1).map((a) => `${a.sx},${a.sy}`));
    assert.equal(covered.size, 9);
    assert.ok(covered.has('0,0') && covered.has('2016,1512') && covered.has('1008,756'));
  });

  test('nonsense sizes give no attempts', () => {
    for (const [w, h] of [[0, 0], [-1, 10], [Number.NaN, 5], [Infinity, 5]] as const) assert.deepEqual(planStillAttempts(w, h), []);
  });

  test('a code drawn at one pixel per module is read after enlarging', async () => {
    const tiny = renderQr(encodeQr(QR.plainUrl), { scale: 1 });
    assert.ok(tiny.width < 60);
    const { codes } = await decodePicture(tiny);
    assert.deepEqual(codes, [QR.plainUrl]);
  });

  test('a phone screenshot with a code somewhere in it is read on the first attempt', async () => {
    const shot = blank(1080, 2340, 248);
    for (let y = 300; y < 2200; y += 90) paste(shot, blank(700, 18, 60), 120, y); // lines of "text"
    paste(shot, renderQr(encodeQr(QR.whatsapp), { scale: 6 }), 260, 900);
    const { codes, attempts } = await decodePicture(shot);
    assert.deepEqual(codes, [QR.whatsapp]);
    assert.equal(attempts, 1);
  });

  test('a small code in a corner of a big photo is found in one of the pieces', async () => {
    const photo = blank(4000, 3000, 180);
    const code = renderQr(encodeQr(QR.plainUrl), { scale: 3 });
    paste(photo, code, 4000 - code.width - 200, 3000 - code.height - 150);
    const { codes, attempts } = await decodePicture(photo);
    assert.deepEqual(codes, [QR.plainUrl]);
    assert.ok(attempts > 1, 'not readable after shrinking the whole photo; found in a full-resolution piece');
  });

  test('a picture without a code uses every attempt and finds nothing', async () => {
    const { codes, attempts } = await decodePicture(blank(2000, 1500, 200));
    assert.deepEqual(codes, []);
    assert.equal(attempts, MAX_ATTEMPTS);
  });
});

describe('worker request handler', () => {
  const request = (r: Record<string, unknown>): WorkerRequest => ({ id: 1, ...r }) as WorkerRequest;

  test('checks text', async () => {
    const res = await handleRequest(request({ type: 'text', input: 'https://example.com/', source: 'paste' }), initialState());
    assert.equal(res.ok && res.result?.kind, 'link');
    assert.equal(res.ok && res.count, 0);
  });

  test('empty text gives no result, not an error', async () => {
    const res = await handleRequest(request({ type: 'text', input: '  ', source: 'paste' }), initialState());
    assert.deepEqual(res, { id: 1, ok: true, result: null, count: 0 });
  });

  test('camera frame: pixels in, classified result out', async () => {
    const frame = blank(640, 480, 210);
    paste(frame, renderQr(encodeQr(QR.signal), { scale: 5 }), 140, 50);
    const res = await handleRequest(request({ type: 'frame', width: 640, height: 480, pixels: pixels(frame), source: 'camera' }), initialState());
    assert.equal(res.ok && res.result?.payload?.kind, 'device-link');
    assert.equal(res.ok && res.result?.display, 'critical');
    assert.equal(res.ok && res.result?.source, 'camera');
    assert.equal(res.ok && res.count, 1);
  });

  test('camera frame without a code: no result yet', async () => {
    const frame = blank(320, 240, 100);
    const res = await handleRequest(request({ type: 'frame', width: 320, height: 240, pixels: pixels(frame), source: 'camera' }), initialState());
    assert.deepEqual(res, { id: 1, ok: true, result: null, count: 0 });
  });

  test('still picture with two codes: the riskiest one is shown and the count is reported', async () => {
    const page = blank(900, 500);
    paste(page, renderQr(encodeQr(QR.plainUrl), { scale: 5 }), 20, 40);
    paste(page, renderQr(encodeQr(QR.signal), { scale: 5 }), 420, 40);
    const res = await handleRequest(request({ type: 'still', width: 900, height: 500, pixels: pixels(page), source: 'picture' }), initialState());
    assert.equal(res.ok && res.count, 2);
    assert.equal(res.ok && res.result?.payload?.kind, 'device-link');
  });

  test('codes from the built-in detector are checked the same way', async () => {
    const res = await handleRequest(request({ type: 'codes', inputs: [QR.plainUrl, QR.plainUrl, QR.upiLure], source: 'camera' }), initialState());
    assert.equal(res.ok && res.count, 2, 'repeats count once');
    assert.equal(res.ok && res.result?.display, 'high');
    const none = await handleRequest(request({ type: 'codes', inputs: [], source: 'camera' }), initialState());
    assert.deepEqual(none, { id: 1, ok: true, result: null, count: 0 });
  });

  test('language and app strings can be switched', async () => {
    const state = initialState();
    await handleRequest(request({ type: 'locale', locale: 'es', catalog: { 'qr.does.deviceLink': 'Vincula un dispositivo nuevo a tu cuenta de {app}' } }), state);
    const res = await handleRequest(request({ type: 'codes', inputs: [QR.signal], source: 'camera' }), state);
    assert.equal(res.ok && res.result?.locale, 'es');
    assert.ok(res.ok && res.result?.payload?.does.startsWith('Vincula'));
    assert.ok(res.ok && res.result?.payload?.facts[0]?.label === 'App', 'missing strings fall back to English');
  });

  test('warming up runs at most twice', async () => {
    const state = initialState();
    for (let i = 0; i < 4; i++) await handleRequest(request({ type: 'warm' }), state);
    assert.equal(state.passes, 2);
    warmEngine(state);
    assert.equal(state.passes, 3);
  });

  test('a broken request becomes "could not check", never an exception', async () => {
    for (const bad of [{ type: 'frame', width: 10, height: 10, pixels: null, source: 'camera' }, { type: 'nonsense' }, { type: 'codes', inputs: null, source: 'camera' }, { type: 'locale', locale: 'es', catalog: null }]) {
      const res = await handleRequest(request(bad), initialState());
      assert.equal(res.id, 1);
      assert.equal(typeof res.ok, 'boolean');
    }
    assert.deepEqual(await handleRequest(request({ type: 'nonsense' }), initialState()), { id: 1, ok: false });
  });

  test('pickRiskiest prefers the most worrying result and the first on a tie', () => {
    const safe = checkQr(QR.plainUrl, EN);
    const high = checkQr(QR.lookalike, EN);
    const critical = checkQr(QR.signal, EN);
    assert.equal(pickRiskiest([]), null);
    assert.equal(pickRiskiest([safe, critical, high]), critical);
    assert.equal(pickRiskiest([high, checkQr(QR.upiLure, EN)]), high);
  });
});
