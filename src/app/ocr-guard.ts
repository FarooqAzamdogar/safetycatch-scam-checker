// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Placed by the build in front of the text reader's worker script (the
// unchanged worker of tesseract.js), so it runs first. That worker handles
// untrusted pictures and was written to download its parts from a CDN. Here it
// gets everything it needs from the page instead, so this guard takes its
// network functions away: it can load one script, the reader itself, from the
// app's own folder, and nothing else. It also cannot store anything.

const scope = self as unknown as { importScripts(...urls: string[]): void; location: { href: string } };
const core = new URL('./core.js', scope.location.href).href;
const load = scope.importScripts.bind(scope);
let loaded = false;

Object.defineProperty(scope, 'importScripts', {
  value: (...urls: unknown[]): void => {
    if (loaded || urls.length !== 1 || new URL(String(urls[0]), scope.location.href).href !== core) throw new TypeError('blocked');
    loaded = true;
    load(core);
  },
  configurable: false,
  writable: false,
});

// The reader carries its WebAssembly inside its own script. It first asks fetch() to
// unpack it and, when that is refused, unpacks it by itself. So fetch stays as a
// function that refuses everything; the other network functions are removed.
try {
  Object.defineProperty(scope, 'fetch', { value: (): Promise<never> => Promise.reject(new TypeError('blocked')), configurable: false, writable: false });
} catch {
  /* already locked */
}

for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'indexedDB', 'caches']) {
  try {
    Object.defineProperty(scope, name, { value: undefined, configurable: false, writable: false });
  } catch {
    /* already locked or not present */
  }
}

export {};
