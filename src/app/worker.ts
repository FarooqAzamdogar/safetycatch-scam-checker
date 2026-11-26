// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Background worker: runs the detection engine and the QR decoder away from
// the page, so the screen never freezes (the engine's first two runs take
// about a second each on a fast computer, several on a cheap phone) and so
// that untrusted pictures and text are processed where there is no page to
// tamper with.
//
// The worker needs no network at all: `lockdown.ts` (imported first, so it
// runs before the engine and the decoder are loaded) removes the worker's own
// network functions.

import './lockdown.ts';
import { handleRequest, initialState, warmEngine, type WorkerRequest } from '../lib/protocol.ts';

interface WorkerScope {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

const scope = self as unknown as WorkerScope;

const state = initialState();
let queue: Promise<void> = Promise.resolve();

scope.addEventListener('message', (event) => {
  const request = event.data as WorkerRequest;
  // One request at a time, in order.
  queue = queue.then(async () => {
    const response = await handleRequest(request, state);
    scope.postMessage(response);
    // After a real check, finish preparing the engine so the next one is quick.
    if (request.type === 'text' && state.passes < 2) setTimeout(() => warmEngine(state), 50);
  });
});
