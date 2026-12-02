// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Service worker. It does three things:
//  1. Stores every file of the app at install time so the app works offline.
//  2. Refuses every request to another server (second layer behind the CSP).
//  3. Receives what other apps share ("Share -> SafetyCatch"): it reads the
//     posted form itself, keeps it in a private cache for the page to pick up,
//     and never forwards it anywhere.
//  4. Stores the text reader's files (the app's own `ocr/` folder) when the
//     page asks for them, because the page itself cannot download anything.
// The file list and version are injected at build time.

import { collectShare, makeStashMeta, SHARE_FLAG } from '../lib/share.ts';
import { OCR_CORE, ocrDataPath, ocrStoreLangs, OCR_WORKER } from '../lib/ocr-plan.ts';
import { cacheName, classifyRequest, isOcrAsset, ocrCacheName, SHARE_CACHE, SHARE_META_KEY, shareFileKey, staleCaches } from '../lib/sw-logic.ts';

declare const self: ServiceWorkerGlobalScope;
declare const __AG_VERSION__: string;
declare const __AG_FILES__: string[];

const CACHE = cacheName(__AG_VERSION__);
const SCOPE = self.registration.scope;
const INDEX = new URL('index.html', SCOPE).href;

self.addEventListener('install', (event) => {
  // No skipWaiting(): an update waits until the app is closed (or until the
  // person taps "Update now"), so a running page never mixes old and new files.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(__AG_FILES__)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of staleCaches(await caches.keys(), CACHE)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/**
 * Store the text reader and the given languages, from the app's own folder.
 * Files that are already stored are not downloaded again, so a download that
 * was cut off continues where it stopped.
 */
async function storeReader(langs: readonly string[]): Promise<boolean> {
  try {
    const cache = await caches.open(ocrCacheName());
    for (const file of [OCR_WORKER, OCR_CORE, ...langs.map(ocrDataPath)]) {
      const url = new URL(file, SCOPE).href;
      if (await cache.match(url)) continue;
      const response = await fetch(url);
      if (!response.ok || response.type !== 'basic') return false;
      await cache.put(url, response);
    }
    return true;
  } catch {
    return false;
  }
}

self.addEventListener('message', (event) => {
  const data = event.data as { type?: string; langs?: unknown } | null;
  if (data?.type === 'skip-waiting') void self.skipWaiting();
  else if (data?.type === 'ocr-store') {
    const port = event.ports[0];
    const langs = ocrStoreLangs(data.langs);
    event.waitUntil((langs ? storeReader(langs) : Promise.resolve(false)).then((ok) => port?.postMessage({ ok })));
  }
});

/** Store a share for the page and send the browser to the app. Nothing leaves the device. */
async function receiveShare(request: Request): Promise<Response> {
  let flag = '1';
  try {
    const form = await request.formData();
    const share = collectShare(form.entries() as Iterable<[string, string | File]>);
    await caches.delete(SHARE_CACHE);
    const stash = await caches.open(SHARE_CACHE);
    const json = JSON.stringify(makeStashMeta(share, Date.now()));
    await stash.put(new URL(SHARE_META_KEY, SCOPE).href, new Response(json, { headers: { 'Content-Type': 'application/json' } }));
    for (let i = 0; i < share.files.length; i++) {
      const file = share.files[i] as File;
      await stash.put(new URL(shareFileKey(i), SCOPE).href, new Response(file, { headers: { 'Content-Type': file.type || 'application/octet-stream' } }));
    }
  } catch {
    flag = 'error';
  }
  return Response.redirect(new URL(`./?${SHARE_FLAG}=${flag}`, SCOPE).href, 303);
}

async function appShell(): Promise<Response> {
  const cache = await caches.open(CACHE);
  // The address may carry shared text in its query (`?text=...`). The page is
  // always answered from the stored copy; if that is somehow missing, only the
  // bare index.html is requested, never the address with its query.
  return (await cache.match(INDEX)) ?? fetch(INDEX);
}

async function cacheFirst(request: Request): Promise<Response> {
  // The text reader's files have their own store, which is kept across updates.
  const cache = await caches.open(isOcrAsset(request.url, SCOPE) ? ocrCacheName() : CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  switch (classifyRequest(request.url, SCOPE, request.method, request.mode)) {
    case 'share':
      event.respondWith(receiveShare(request));
      return;
    case 'navigate':
      event.respondWith(appShell());
      return;
    case 'cache-first':
      event.respondWith(cacheFirst(request));
      return;
    default:
      event.respondWith(Response.error());
  }
});
