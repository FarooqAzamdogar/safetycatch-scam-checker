// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Loads the interface strings of one language on demand, so a phone only
// downloads and parses the language it uses. English is always built in and
// is the fallback for anything missing.

import { type Catalog, en } from '../lib/i18n/index.ts';

const LOADERS: Readonly<Record<string, () => Promise<Catalog>>> = {
  es: () => import('../lib/i18n/es.ts').then((m) => m.es),
  fr: () => import('../lib/i18n/fr.ts').then((m) => m.fr),
  pt: () => import('../lib/i18n/pt.ts').then((m) => m.pt),
  ar: () => import('../lib/i18n/ar.ts').then((m) => m.ar),
  hi: () => import('../lib/i18n/hi.ts').then((m) => m.hi),
  ur: () => import('../lib/i18n/ur.ts').then((m) => m.ur),
  id: () => import('../lib/i18n/id.ts').then((m) => m.id),
};

/** The catalog for a locale code. Falls back to English if it cannot be loaded. */
export async function loadCatalog(locale: string): Promise<Catalog> {
  const loader = LOADERS[locale];
  if (!loader) return en;
  try {
    return await loader();
  } catch {
    return en;
  }
}
