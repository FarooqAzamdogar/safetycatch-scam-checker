// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Reading text from a picture (a screenshot of a message): the plain facts
// that the page, the service worker, the build and the tests share. Kept pure
// so it can be unit-tested.
//
// The text reader (Tesseract, compiled to WebAssembly) and its language data
// are big, so they are never part of the app's first download. They are
// fetched from the app's own site the first time a person asks for a picture
// to be read, and kept on the device after that.

/**
 * Versions of the three packages the reader is copied from at build time
 * (tesseract.js, tesseract.js-core, @tesseract.js-data/*). It names the cache
 * that holds the files, so a new version replaces the old files.
 * A test keeps it equal to package.json.
 */
export const OCR_VERSION = '7.0.0-6.1.2-1.0.0';

/** Folder of the reader's files inside the app. */
export const OCR_DIR = 'ocr';
/** The reader's worker script (the upstream worker behind our network guard). */
export const OCR_WORKER = `${OCR_DIR}/worker.js`;
/** The reader itself: Tesseract as WebAssembly inside one script. */
export const OCR_CORE = `${OCR_DIR}/core.js`;

/** Tesseract language codes that ship with the app. */
export const OCR_LANGS = ['eng', 'spa', 'fra', 'por', 'ara', 'hin', 'urd', 'ind'] as const;
type OcrLang = (typeof OCR_LANGS)[number];

const BY_LOCALE: Readonly<Record<string, OcrLang>> = { en: 'eng', es: 'spa', fr: 'fra', pt: 'por', ar: 'ara', hi: 'hin', ur: 'urd', id: 'ind' };

/**
 * Languages to read a picture with: the app's language first, then English
 * (links, numbers and brand names are in Latin letters in every language).
 */
export function ocrLanguages(locale: string): OcrLang[] {
  const own = BY_LOCALE[locale] ?? 'eng';
  return own === 'eng' ? ['eng'] : [own, 'eng'];
}

/** Where a language's data is inside the app. */
export function ocrDataPath(lang: string): string {
  return `${OCR_DIR}/lang/${lang}.traineddata.gz`;
}

/**
 * The language list of a "store the reader" request, checked. The service
 * worker downloads nothing but the files named here, so a page cannot make it
 * request anything else. Null when the request is not valid.
 */
export function ocrStoreLangs(value: unknown): OcrLang[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 2) return null;
  const langs: OcrLang[] = [];
  for (const v of value) {
    const known = OCR_LANGS.find((l) => l === v);
    if (!known) return null;
    if (!langs.includes(known)) langs.push(known);
  }
  return langs;
}

/** Longest side, in pixels, of the picture handed to the reader (memory on cheap phones). */
export const OCR_MAX_SIDE = 2400;
/** Small pictures are enlarged to at least this: small letters are read badly. */
const OCR_MIN_SIDE = 1000;

/** Size at which a picture is drawn for the reader. */
export function ocrSize(width: number, height: number): { width: number; height: number } {
  const long = Math.max(width, height, 1);
  let scale = 1;
  if (long > OCR_MAX_SIDE) scale = OCR_MAX_SIDE / long;
  else if (long < OCR_MIN_SIDE) scale = Math.min(3, OCR_MIN_SIDE / long);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Tidy what the reader returned: no empty lines, no stray spaces. */
export function cleanOcrText(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/** Is there enough text to judge? A few stray marks from a photo are not a message. */
export function hasEnoughText(text: string): boolean {
  const letters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  return letters >= 12;
}
