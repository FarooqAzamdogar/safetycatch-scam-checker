// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Reads the text in a picture (a screenshot of a message) on this device.
// Loaded only when a person asks for a picture to be read.
//
// How it stays private and offline:
// - The page cannot make network requests. It asks the app's service worker
//   to store the reader's files (from the app's own site, nothing else), then
//   takes the language data out of that store itself.
// - The reader runs in its own worker with its network functions removed
//   (src/app/ocr-guard.ts). The picture and the language data are handed to it
//   by message. The worker is closed after every picture.
// - The picture is drawn on a canvas in memory and forgotten. It is never
//   stored and never leaves the device.

import { cleanOcrText, OCR_CORE, ocrDataPath, ocrLanguages, ocrSize, OCR_WORKER } from '../lib/ocr-plan.ts';
import { ocrCacheName } from '../lib/sw-logic.ts';
import { scriptUrl } from './checker.ts';

/** Why a picture could not be read. */
type OcrProblem = 'unsupported' | 'download' | 'bad-image' | 'failed';
export type OcrOutcome = { ok: true; text: string } | { ok: false; problem: OcrProblem };
/** `prepare`: getting the reader ready (a download the first time). `read`: reading, with how far it is (0 to 1). */
export type OcrStage = (stage: 'prepare' | 'read', fraction: number) => void;

/** The first use downloads several megabytes, possibly over a slow phone connection. */
const STORE_TIMEOUT_MS = 240_000;
const READ_TIMEOUT_MS = 180_000;

class Problem extends Error {
  readonly problem: OcrProblem;
  constructor(problem: OcrProblem) {
    super(problem);
    this.problem = problem;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, problem: OcrProblem): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Problem(problem)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Problem(problem));
      },
    );
  });
}

/** Ask the service worker to store the reader's files, then take the language data from the store. */
async function languageData(langs: readonly string[]): Promise<{ code: string; data: Uint8Array }[]> {
  if (!('serviceWorker' in navigator) || !('caches' in globalThis) || typeof WebAssembly !== 'object') throw new Problem('unsupported');
  const registration = await withTimeout(navigator.serviceWorker.ready, 15_000, 'unsupported');
  const worker = registration.active;
  if (!worker) throw new Problem('unsupported');
  const stored = await withTimeout(
    new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = (event: MessageEvent) => resolve((event.data as { ok?: boolean } | null)?.ok === true);
      worker.postMessage({ type: 'ocr-store', langs }, [channel.port2]);
    }),
    STORE_TIMEOUT_MS,
    'download',
  );
  if (!stored) throw new Problem('download');
  const base = new URL('./', location.href).href;
  const store = await caches.open(ocrCacheName());
  const out: { code: string; data: Uint8Array }[] = [];
  for (const code of langs) {
    const file = await store.match(new URL(ocrDataPath(code), base).href);
    if (!file) throw new Problem('download');
    out.push({ code, data: new Uint8Array(await file.arrayBuffer()) });
  }
  return out;
}

/** The picture as PNG bytes, at a size the reader handles well, on a white background. */
async function pictureBytes(file: Blob): Promise<Uint8Array> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Problem('bad-image');
  }
  try {
    const size = ocrSize(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Problem('failed');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Problem('failed');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

interface ReaderMessage {
  jobId?: string;
  status?: 'resolve' | 'reject' | 'progress';
  data?: unknown;
}

/** Run the reader's worker once: load, give it the language data, read the picture, close. */
function runReader(image: Uint8Array, langs: { code: string; data: Uint8Array }[], onStage: OcrStage): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let worker: Worker;
    try {
      // A classic worker: the upstream script loads the reader with importScripts.
      worker = new Worker(scriptUrl(`./${OCR_WORKER}`));
    } catch {
      reject(new Problem('unsupported'));
      return;
    }
    const waiting = new Map<string, { done: (data: unknown) => void; progress: boolean }>();
    let next = 0;
    const finish = (error: Problem | null, text = ''): void => {
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(error);
      else resolve(text);
    };
    const timer = setTimeout(() => finish(new Problem('failed')), READ_TIMEOUT_MS);
    worker.addEventListener('error', () => finish(new Problem('failed')));
    worker.addEventListener('messageerror', () => finish(new Problem('failed')));
    worker.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as ReaderMessage;
      const job = typeof message.jobId === 'string' ? waiting.get(message.jobId) : undefined;
      if (!job) return;
      if (message.status === 'progress') {
        const p = message.data as { status?: string; progress?: number } | null;
        if (job.progress && p?.status === 'recognizing text' && typeof p.progress === 'number') onStage('read', Math.min(1, Math.max(0, p.progress)));
      } else if (message.status === 'resolve') {
        waiting.delete(message.jobId as string);
        job.done(message.data);
      } else finish(new Problem('failed'));
    });
    const call = (action: string, payload: unknown, transfer: Transferable[] = [], progress = false): Promise<unknown> =>
      new Promise<unknown>((done) => {
        const jobId = `job-${++next}`;
        waiting.set(jobId, { done, progress });
        worker.postMessage({ workerId: 'reader', jobId, action, payload }, transfer);
      });
    const names = langs.map((l) => l.code).join('+');
    void (async () => {
      await call('load', { options: { lstmOnly: true, corePath: new URL(`./${OCR_CORE}`, location.href).href, logging: false } });
      // The data is handed over, so the worker fetches nothing; `cacheMethod: 'none'` means it stores nothing either.
      await call('loadLanguage', { langs, options: { cacheMethod: 'none', lstmOnly: true } }, langs.map((l) => l.data.buffer as ArrayBuffer));
      await call('initialize', { langs: names, oem: 1 });
      onStage('read', 0);
      // Page segmentation 3: find the blocks of text by itself (chat bubbles, headers, buttons).
      const result = (await call('recognize', { image, options: { tessedit_pageseg_mode: '3' }, output: { text: true } }, [image.buffer as ArrayBuffer], true)) as { text?: unknown } | null;
      finish(null, cleanOcrText(result?.text));
    })().catch(() => finish(new Problem('failed')));
  });
}

/**
 * Read the text in a picture.
 * @param locale  the app's language: its letters are read first, then English
 */
export async function readPictureText(file: Blob, locale: string, onStage: OcrStage): Promise<OcrOutcome> {
  try {
    onStage('prepare', 0);
    const image = await pictureBytes(file);
    const langs = await languageData(ocrLanguages(locale));
    return { ok: true, text: await runReader(image, langs, onStage) };
  } catch (e) {
    return { ok: false, problem: e instanceof Problem ? e.problem : 'failed' };
  }
}
