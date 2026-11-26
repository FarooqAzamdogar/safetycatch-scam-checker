// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// The app's own message catalog (interface strings). Findings and advice come
// from the engine and are translated with the engine's `localize`.

import { isolate } from '../text.ts';
import { en, type MessageKey } from './en.ts';

export type { MessageKey } from './en.ts';
export { en } from './en.ts';

/** A complete catalog: every key of the English source. */
export type Catalog = Readonly<Record<MessageKey, string>>;
/** Values for `{placeholders}`. Strings are untrusted and get wrapped in Unicode isolates. */
export type Params = Readonly<Record<string, string | number>>;
/** Looks up a message and fills in its placeholders. */
export type Translator = (key: MessageKey, params?: Params) => string;

/** A language the interface is available in. */
export interface LocaleInfo {
  /** BCP-47 primary language code. */
  code: string;
  /** The language's own name, shown in the picker. */
  name: string;
  dir: 'ltr' | 'rtl';
  /** False while the translation is a machine translation awaiting native review. */
  reviewed: boolean;
}

/** Interface languages, in picker order. The same set the engine can translate findings into. */
export const LOCALES: readonly LocaleInfo[] = Object.freeze([
  { code: 'en', name: 'English', dir: 'ltr', reviewed: true },
  { code: 'es', name: 'Español', dir: 'ltr', reviewed: false },
  { code: 'fr', name: 'Français', dir: 'ltr', reviewed: false },
  { code: 'pt', name: 'Português', dir: 'ltr', reviewed: false },
  { code: 'ar', name: 'العربية', dir: 'rtl', reviewed: false },
  { code: 'hi', name: 'हिन्दी', dir: 'ltr', reviewed: false },
  { code: 'ur', name: 'اردو', dir: 'rtl', reviewed: false },
  { code: 'id', name: 'Bahasa Indonesia', dir: 'ltr', reviewed: false },
] as const);

export const DEFAULT_LOCALE = 'en';

/** Details of a supported locale code, or undefined. */
export function localeInfo(code: string): LocaleInfo | undefined {
  return LOCALES.find((l) => l.code === code);
}

/** Text direction for a locale code (`ltr` for unknown codes). */
export function dirOf(code: string): 'ltr' | 'rtl' {
  return localeInfo(code)?.dir ?? 'ltr';
}

/** Map a BCP-47 tag to a supported locale code (`pt-BR` to `pt`, `ur_PK` to `ur`), or undefined. */
export function matchLocale(tag: unknown): string | undefined {
  if (typeof tag !== 'string') return undefined;
  const primary = tag.trim().toLowerCase().replace(/_/g, '-').split('-')[0] ?? '';
  return localeInfo(primary)?.code;
}

/**
 * Choose the interface language: the person's saved choice if it is still
 * supported, otherwise the first browser language we have, otherwise English.
 */
export function pickLocale(browserLanguages: readonly unknown[], saved?: string | null): string {
  const stored = matchLocale(saved ?? undefined);
  if (stored) return stored;
  for (const tag of browserLanguages) {
    const match = matchLocale(tag);
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}

const PLACEHOLDER_RE = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

/** Names of the `{placeholders}` in a template, sorted, without duplicates. */
export function placeholders(template: string): string[] {
  const names = new Set<string>();
  for (const m of template.matchAll(PLACEHOLDER_RE)) names.add(m[1] ?? '');
  return [...names].sort();
}

/**
 * Fill `{placeholders}`. Text values are wrapped in Unicode isolates so that a
 * right-to-left name or a hostile value cannot reorder the sentence around it.
 * Numbers are inserted as they are. Unknown placeholders become empty.
 */
export function format(template: string, params?: Params): string {
  return template.replace(PLACEHOLDER_RE, (_m, name: string) => {
    const value = params?.[name];
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' ? isolate(value) : '';
  });
}

/** Build a translator for a catalog. Missing keys fall back to English, then to the key itself. */
export function makeTranslator(catalog: Partial<Catalog>, fallback: Catalog = en): Translator {
  return (key, params) => format(catalog[key] ?? fallback[key] ?? key, params);
}
