// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Imported FIRST by the background worker, so it runs before the engine and
// the QR decoder are even loaded. The worker needs no network at all: as a
// last line of defence behind the Content Security Policy and the service
// worker, it removes its own network functions.

for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'RTCPeerConnection', 'importScripts']) {
  try {
    Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false });
  } catch {
    /* already locked or not present */
  }
}

export {};
