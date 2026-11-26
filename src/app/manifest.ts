// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// The web app manifest, built by code so that it can be tested and so that
// its share target always matches what the service worker and the page expect.

import { SHARE_FIELD } from '../lib/share.ts';
import { SHARE_ACTION } from '../lib/sw-logic.ts';
import { APP_NAME } from '../version.ts';

export const THEME_COLOR = '#0b5d5b';
export const BACKGROUND_COLOR = '#f6f7f8';

export interface ManifestText {
  /** Full name shown at install time. */
  name: string;
  description: string;
  /** Label of the home-screen shortcut that opens the scanner. */
  scanShortcut: string;
}

/**
 * Build the manifest. Every address is relative ("./"), so the app works from
 * any folder of a static host (for example https://user.github.io/app/).
 */
export function buildManifest(text: ManifestText): Record<string, unknown> {
  return {
    id: './',
    name: text.name,
    short_name: APP_NAME,
    description: text.description,
    lang: 'en',
    dir: 'auto',
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'any',
    background_color: BACKGROUND_COLOR,
    theme_color: THEME_COLOR,
    categories: ['security', 'utilities'],
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    // "Share -> SafetyCatch" from any Android app. POST keeps the shared text
    // out of the address; the service worker handles it and never forwards it.
    share_target: {
      action: `./${SHARE_ACTION}`,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: {
        title: SHARE_FIELD.title,
        text: SHARE_FIELD.text,
        url: SHARE_FIELD.url,
        files: [{ name: SHARE_FIELD.files, accept: ['image/*'] }],
      },
    },
    shortcuts: [{ name: text.scanShortcut, url: './#scan', icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] }],
  };
}
