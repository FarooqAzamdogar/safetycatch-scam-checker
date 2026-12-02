// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// The Content Security Policy, defined once and used by the HTML <meta> tag,
// the _headers file for static hosts, and the local server.
//
// The page is allowed to load its own scripts, styles, icons, manifest and
// workers, and NOTHING else:
// - `connect-src 'none'` (in the page): the page cannot make any network
//   request from script. No fetch, no XMLHttpRequest, no WebSocket, no beacon.
// - No 'unsafe-inline', no 'unsafe-eval', no WebAssembly, no remote hosts.
// - `form-action 'none'`: nothing typed or pasted can be posted anywhere.
// - `require-trusted-types-for 'script'`: in browsers that support Trusted
//   Types, assigning a string to innerHTML or to a script URL throws. The app
//   has one policy (`ag-urls`) that can only name its own three worker scripts.
// - The camera stream is not a network resource; `media-src 'none'` still
//   blocks loading any audio or video file.

const common = (scriptSrc: string): readonly string[] => [
  "default-src 'none'",
  `script-src ${scriptSrc}`,
  "style-src 'self'",
  "img-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "font-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
];

/** Name of the app's only Trusted Types policy. */
export const TRUSTED_TYPES_POLICY = 'ag-urls';

const TRUSTED_TYPES: readonly string[] = ["require-trusted-types-for 'script'", `trusted-types ${TRUSTED_TYPES_POLICY}`];

/**
 * Policy of the page, placed in a <meta> tag. It is the strictest one: the
 * page itself can make no network connections at all.
 */
export const CSP_META = [...common("'self'"), "connect-src 'none'", ...TRUSTED_TYPES].join('; ');

/**
 * Policy sent as an HTTP header by hosts that support headers (and by the
 * local server). It applies to every file, including the service worker and
 * the background worker. The service worker must be able to download the
 * app's own files to store them for offline use, so the header allows
 * `connect-src 'self'`; the page's <meta> policy above is applied on top of it
 * and removes even that for the page. `frame-ancestors` only works in a header.
 *
 * `'wasm-unsafe-eval'` is here for one file: the optional text reader
 * (`ocr/worker.js`, a worker that is started only when a person asks for a
 * picture to be read) is WebAssembly. A worker follows the policy of its own
 * file, which is this header. The page follows this header AND its <meta>
 * policy, and the <meta> policy does not allow WebAssembly, so the page still
 * cannot run any.
 */
export const CSP_HEADER = [...common("'self' 'wasm-unsafe-eval'"), "connect-src 'self'", "frame-ancestors 'none'"].join('; ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CSP_HEADER,
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  // The camera is the only device feature the app uses.
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), display-capture=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
