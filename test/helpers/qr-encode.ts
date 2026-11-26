// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// A small QR Code encoder, written for the tests and the browser smoke test so
// that the QR pictures they scan do NOT come from the decoder library under
// test. Byte mode only, error-correction levels L and M, versions 1 to 40.
// Written from ISO/IEC 18004 (the per-version block tables are the standard's).
// test/qr-encode.test.ts checks every version by decoding it again and
// compares the modules bit for bit with a second, independent encoder.
//
// Not shipped in the app.

export type Ecc = 'L' | 'M';

/** Error-correction codewords per block, index = version (ISO/IEC 18004 table 9). */
const ECC_PER_BLOCK: Readonly<Record<Ecc, readonly number[]>> = {
  L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
};
/** Number of error-correction blocks, index = version. */
const BLOCKS: Readonly<Record<Ecc, readonly number[]>> = {
  L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
};
/** Format-information bits for each level. */
const FORMAT_BITS: Readonly<Record<Ecc, number>> = { L: 1, M: 0 };

export interface QrCode {
  version: number;
  ecc: Ecc;
  mask: number;
  /** Modules per side. */
  size: number;
  /** `modules[y][x]` is true for a dark module. */
  modules: boolean[][];
}

export interface EncodeOptions {
  ecc?: Ecc;
  /** Use at least this version (1-40). */
  minVersion?: number;
  /** Force a mask pattern (0-7) instead of choosing the best one. */
  mask?: number;
}

function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

/** Number of data codewords (bytes) a version holds at a level. */
export function dataCodewords(version: number, ecc: Ecc): number {
  return Math.floor(rawDataModules(version) / 8) - (ECC_PER_BLOCK[ecc][version] ?? 0) * (BLOCKS[ecc][version] ?? 0);
}

function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const numAlign = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + numAlign * 3 + 5) / (numAlign * 4 - 4)) * 2;
  const result = [6];
  for (let pos = version * 4 + 10; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

// Reed-Solomon over GF(2^8) with the QR polynomial 0x11D.
function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsDivisor(degree: number): number[] {
  const result: number[] = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j] ?? 0, root);
      if (j + 1 < degree) result[j] = (result[j] ?? 0) ^ (result[j + 1] ?? 0);
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const result: number[] = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ (result.shift() ?? 0);
    result.push(0);
    for (let i = 0; i < divisor.length; i++) result[i] = (result[i] ?? 0) ^ gfMul(divisor[i] ?? 0, factor);
  }
  return result;
}

/** Split the data into blocks, add error correction and interleave (ISO/IEC 18004 section 7.6). */
function addEccAndInterleave(data: readonly number[], version: number, ecc: Ecc): number[] {
  const numBlocks = BLOCKS[ecc][version] ?? 1;
  const blockEccLen = ECC_PER_BLOCK[ecc][version] ?? 0;
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);
  const divisor = rsDivisor(blockEccLen);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1));
    k += dat.length;
    const eccBytes = rsRemainder(dat, divisor);
    if (i < numShortBlocks) dat.push(0); // placeholder so that all blocks have equal length
    blocks.push(dat.concat(eccBytes));
  }
  const result: number[] = [];
  const blockLen = blocks[0]?.length ?? 0;
  for (let i = 0; i < blockLen; i++) {
    blocks.forEach((block, j) => {
      // Skip the placeholder of the short blocks.
      if (i !== shortBlockLen - blockEccLen || j >= numShortBlocks) result.push(block[i] ?? 0);
    });
  }
  return result;
}

function maskAt(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

/** Penalty score of a finished symbol (ISO/IEC 18004 section 7.8.3); lower is better. */
function penalty(m: readonly boolean[][]): number {
  const size = m.length;
  const at = (x: number, y: number): boolean => m[y]?.[x] === true;
  let score = 0;
  // N1: runs of five or more in a row or column.
  for (let a = 0; a < size; a++) {
    for (const horizontal of [true, false]) {
      let run = 1;
      for (let b = 1; b <= size; b++) {
        const same = b < size && (horizontal ? at(b, a) === at(b - 1, a) : at(a, b) === at(a, b - 1));
        if (same) run++;
        else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
    }
  }
  // N2: 2x2 blocks of one colour.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = at(x, y);
      if (c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1)) score += 3;
    }
  }
  // N3: finder-like 1:1:3:1:1 patterns with four light modules on one side.
  const patterns = [
    [true, false, true, true, true, false, true, false, false, false, false],
    [false, false, false, false, true, false, true, true, true, false, true],
  ];
  for (let a = 0; a < size; a++) {
    for (let b = 0; b + 11 <= size; b++) {
      for (const p of patterns) {
        if (p.every((v, k) => at(b + k, a) === v)) score += 40;
        if (p.every((v, k) => at(a, b + k) === v)) score += 40;
      }
    }
  }
  // N4: balance of dark and light.
  let dark = 0;
  for (const row of m) for (const cell of row) if (cell) dark++;
  score += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return score;
}

/** Encode text as a QR Code symbol (byte mode, UTF-8). */
export function encodeQr(text: string, options: EncodeOptions = {}): QrCode {
  const ecc = options.ecc ?? 'M';
  const bytes = [...new TextEncoder().encode(text)];
  let version = Math.max(1, options.minVersion ?? 1);
  for (; ; version++) {
    if (version > 40) throw new RangeError('text too long for a QR code');
    const bitsNeeded = 4 + (version <= 9 ? 8 : 16) + bytes.length * 8;
    if (bitsNeeded <= dataCodewords(version, ecc) * 8) break;
  }
  const capacityBits = dataCodewords(version, ecc) * 8;

  // Bit stream: mode 0100 (byte), character count, data, terminator, padding.
  const bits: number[] = [];
  const push = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacityBits - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacityBits; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let k = 0; k < 8; k++) byte = (byte << 1) | (bits[i + k] ?? 0);
    data.push(byte);
  }
  const codewords = addEccAndInterleave(data, version, ecc);

  const size = version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const setFunction = (x: number, y: number, dark: boolean): void => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    (modules[y] as boolean[])[x] = dark;
    (isFunction[y] as boolean[])[x] = true;
  };

  // Function patterns.
  for (let i = 0; i < size; i++) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  }
  const align = alignmentPositions(version);
  align.forEach((ax, i) => {
    align.forEach((ay, j) => {
      const last = align.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; // finder corners
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFunction(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    });
  });
  const drawFormat = (mask: number): void => {
    const info = (FORMAT_BITS[ecc] << 3) | mask;
    let rem = info;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const value = ((info << 10) | rem) ^ 0x5412;
    const bit = (i: number): boolean => ((value >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFunction(8, i, bit(i));
    setFunction(8, 7, bit(6));
    setFunction(8, 8, bit(7));
    setFunction(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFunction(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setFunction(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFunction(8, size - 15 + i, bit(i));
    setFunction(8, size - 8, true); // always dark
  };
  drawFormat(0);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const value = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((value >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(a, b, dark);
      setFunction(b, a, dark);
    }
  }

  // Data modules in the zigzag order.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (isFunction[y]?.[x] === false && i < codewords.length * 8) {
          (modules[y] as boolean[])[x] = (((codewords[i >>> 3] ?? 0) >>> (7 - (i & 7))) & 1) !== 0;
          i++;
        }
      }
    }
  }

  const applyMask = (mask: number): void => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (isFunction[y]?.[x] === false && maskAt(mask, x, y)) (modules[y] as boolean[])[x] = !(modules[y] as boolean[])[x];
      }
    }
  };
  let mask = options.mask ?? -1;
  if (mask < 0 || mask > 7) {
    let best = Infinity;
    for (let candidate = 0; candidate < 8; candidate++) {
      applyMask(candidate);
      drawFormat(candidate);
      const score = penalty(modules);
      if (score < best) {
        best = score;
        mask = candidate;
      }
      applyMask(candidate); // undo (XOR)
    }
  }
  applyMask(mask);
  drawFormat(mask);
  return { version, ecc, mask, size, modules };
}

export interface RenderOptions {
  /** Pixels per module (default 6). */
  scale?: number;
  /** Quiet zone in modules (default 4). */
  border?: number;
  /** Grey level of dark modules, 0-255 (default 0). */
  dark?: number;
  /** Grey level of light modules, 0-255 (default 255). */
  light?: number;
}

/** A picture in the shape of a canvas `ImageData`. */
export interface Picture {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Draw a symbol as an RGBA picture. */
export function renderQr(qr: QrCode, options: RenderOptions = {}): Picture {
  const scale = options.scale ?? 6;
  const border = options.border ?? 4;
  const dark = options.dark ?? 0;
  const light = options.light ?? 255;
  const side = (qr.size + border * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    const my = Math.floor(y / scale) - border;
    for (let x = 0; x < side; x++) {
      const mx = Math.floor(x / scale) - border;
      const v = qr.modules[my]?.[mx] === true ? dark : light;
      const o = (y * side + x) * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  }
  return { width: side, height: side, data };
}

/** Paste one picture onto another at (left, top). Used to build screenshots with a code somewhere in them. */
export function paste(onto: Picture, picture: Picture, left: number, top: number): void {
  for (let y = 0; y < picture.height; y++) {
    const ty = top + y;
    if (ty < 0 || ty >= onto.height) continue;
    for (let x = 0; x < picture.width; x++) {
      const tx = left + x;
      if (tx < 0 || tx >= onto.width) continue;
      const s = (y * picture.width + x) * 4;
      const d = (ty * onto.width + tx) * 4;
      onto.data[d] = picture.data[s] ?? 0;
      onto.data[d + 1] = picture.data[s + 1] ?? 0;
      onto.data[d + 2] = picture.data[s + 2] ?? 0;
      onto.data[d + 3] = 255;
    }
  }
}

/** A plain one-colour picture. */
export function blank(width: number, height: number, grey = 255): Picture {
  const data = new Uint8ClampedArray(width * height * 4).fill(grey);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width, height, data };
}
