// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Reading text from a picture: the plan (which languages, which files, what
// the service worker may store) and the promises its source has to keep.
// The reading itself needs a browser and is covered by the smoke test.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LOCALES } from '../src/lib/i18n/index.ts';
import { cleanOcrText, hasEnoughText, OCR_CORE, ocrDataPath, OCR_DIR, OCR_LANGS, ocrLanguages, OCR_MAX_SIDE, ocrSize, ocrStoreLangs, OCR_VERSION, OCR_WORKER } from '../src/lib/ocr-plan.ts';
import { ocrCacheName } from '../src/lib/sw-logic.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

describe('text reader: plan', () => {
  test('every language of the app is read with its own letters first, then English', () => {
    assert.deepEqual(ocrLanguages('en'), ['eng']);
    assert.deepEqual(ocrLanguages('ur'), ['urd', 'eng']);
    assert.deepEqual(ocrLanguages('ar'), ['ara', 'eng']);
    assert.deepEqual(ocrLanguages('klingon'), ['eng']);
    const used = new Set<string>();
    for (const locale of LOCALES) {
      const langs = ocrLanguages(locale.code);
      assert.ok(langs.length >= 1 && langs.length <= 2 && langs.at(-1) === 'eng', locale.code);
      for (const l of langs) used.add(l);
    }
    assert.deepEqual([...used].sort(), [...OCR_LANGS].sort(), 'no language data is shipped that no language of the app uses');
  });

  test('the language data of every shipped language is in the installed package', () => {
    for (const lang of OCR_LANGS) {
      assert.ok(existsSync(path.join(ROOT, 'node_modules', '@tesseract.js-data', lang, '4.0.0_best_int', `${lang}.traineddata.gz`)), lang);
      assert.equal(ocrDataPath(lang), `ocr/lang/${lang}.traineddata.gz`);
    }
    assert.ok(OCR_WORKER.startsWith(`${OCR_DIR}/`) && OCR_CORE.startsWith(`${OCR_DIR}/`));
  });

  test('the version in the cache name is the version of the packages', () => {
    const pkg = JSON.parse(read('package.json')) as { devDependencies: Record<string, string> };
    const data = new Set(OCR_LANGS.map((l) => pkg.devDependencies[`@tesseract.js-data/${l}`]));
    assert.equal(data.size, 1, 'all language data packages have the same version');
    assert.equal(OCR_VERSION, `${pkg.devDependencies['tesseract.js']}-${pkg.devDependencies['tesseract.js-core']}-${[...data][0]}`);
    assert.ok(ocrCacheName().endsWith(OCR_VERSION));
    for (const [name, range] of Object.entries(pkg.devDependencies)) if (name.includes('tesseract')) assert.ok(/^\d+\.\d+\.\d+$/.test(range), `${name} must be pinned exactly`);
  });

  test('the service worker stores nothing but known language files', () => {
    assert.deepEqual(ocrStoreLangs(['urd', 'eng']), ['urd', 'eng']);
    assert.deepEqual(ocrStoreLangs(['eng', 'eng']), ['eng']);
    for (const bad of [null, undefined, 'eng', [], ['eng', 'urd', 'ara'], ['../app'], ['deu'], [42], ['eng', 'https://evil.example/x'], { 0: 'eng', length: 1 }]) {
      assert.equal(ocrStoreLangs(bad), null, JSON.stringify(bad));
    }
  });

  test('pictures are shrunk to save memory and small ones enlarged to be readable', () => {
    assert.deepEqual(ocrSize(1080, 2400), { width: 1080, height: 2400 });
    const big = ocrSize(3000, 6000);
    assert.equal(Math.max(big.width, big.height), OCR_MAX_SIDE);
    assert.equal(big.width * 2, big.height);
    assert.deepEqual(ocrSize(500, 250), { width: 1000, height: 500 });
    assert.deepEqual(ocrSize(100, 50), { width: 300, height: 150 }, 'never more than three times');
    assert.deepEqual(ocrSize(0, 0), { width: 1, height: 1 });
  });

  test('what was read is tidied, and a few stray marks are not a message', () => {
    assert.equal(cleanOcrText('  Your   parcel \r\n\n  is held.  \n'), 'Your parcel\nis held.');
    assert.equal(cleanOcrText(undefined), '');
    assert.equal(cleanOcrText({ text: 'x' }), '');
    assert.ok(!hasEnoughText(''));
    assert.ok(!hasEnoughText('| _ . ~ ii 3'));
    assert.ok(hasEnoughText('Your parcel is held'));
    assert.ok(hasEnoughText('آپ کا پارسل روک لیا گیا ہے'));
  });
});

describe('text reader: promises kept by the source code', () => {
  const strip = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  test('the reader worker loses its network and storage functions before the upstream code runs', () => {
    const guard = strip(read('src/app/ocr-guard.ts'));
    for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'indexedDB', 'caches']) assert.ok(guard.includes(`'${name}'`), name);
    assert.ok(guard.includes("Promise.reject(new TypeError('blocked'))"), 'fetch refuses everything');
    assert.ok(guard.includes("'importScripts'") && guard.includes('./core.js'), 'importScripts is limited to the reader itself');
    const build = read('scripts/build.ts');
    assert.ok(build.indexOf('guard.outputFiles[0]?.text') < build.indexOf('${upstreamWorker}`'), 'the guard is placed in front of the upstream worker');
  });

  test('the page hands the picture and the data to the reader; nothing is fetched from a CDN', () => {
    const page = strip(read('src/app/ocr.ts'));
    assert.ok(page.includes("cacheMethod: 'none'"), 'the reader keeps no copy of its own');
    assert.ok(page.includes('corePath') && !/https?:\/\//.test(page));
    assert.ok(page.includes('worker.terminate()'), 'the reader is closed after each picture');
    assert.ok(read('src/app/main.ts').includes("import('./ocr.ts')"), 'loaded only on request');
  });

  test('the first download of the app does not include the reader', () => {
    const build = read('scripts/build.ts');
    assert.ok(/const files = .*!isReader\(f\)/.test(build), 'reader files are not in the precache list');
  });
});
