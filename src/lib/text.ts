// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Helpers for showing untrusted text (shared messages, QR payloads, links).
// Everything here is pure and safe to run on hostile input.

/**
 * Characters that are invisible or that reorder text: C0/C1 controls (except
 * tab and line feed), soft hyphen, zero-width characters and bidi controls.
 * Shown as `<U+XXXX>` so nothing can hide inside a link or a name.
 */
const INVISIBLE_RE =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f­؜᠎​-‏‪-‮⁠-⁤⁦-⁯﻿￹-￻]/g;

/** First strong isolate / pop directional isolate: keeps a value from reordering the sentence around it. */
const FSI = '⁨';
const PDI = '⁩';

function hex(codePoint: number): string {
  return `<U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}>`;
}

/** Cut a string without splitting a surrogate pair. */
export function safeSlice(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return cut;
}

export interface VisibleOptions {
  /** Maximum number of characters kept (default 300). Longer text ends with "…". */
  max?: number;
  /** Replace line breaks and tabs with single spaces (default false). */
  oneLine?: boolean;
}

/**
 * Make untrusted text safe to show: invisible and direction-changing
 * characters become `<U+XXXX>`, broken surrogates become U+FFFD, and the
 * result is capped. The output is still plain text: always put it in the page
 * with `textContent`, never as HTML.
 */
export function visible(input: unknown, options: VisibleOptions = {}): string {
  const max = options.max ?? 300;
  let text = typeof input === 'string' ? input : input === null || input === undefined ? '' : String(input);
  // Work on a bounded prefix so a huge input cannot make this slow.
  const truncated = text.length > max;
  text = safeSlice(text, max);
  text = text.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '�');
  if (options.oneLine) text = text.replace(/[\t\n\r]+/g, ' ');
  else text = text.replace(/\r\n?/g, '\n');
  text = text.replace(INVISIBLE_RE, (ch) => hex(ch.codePointAt(0) ?? 0));
  return truncated ? `${text}…` : text;
}

/**
 * Remove invisible and direction-changing characters. The engine does the same
 * before it reads a link, so an address cleaned this way is the address that
 * was actually checked.
 */
export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE_RE, '');
}

/** True when the text contains characters that {@link visible} would spell out. */
export function hasInvisible(text: string): boolean {
  INVISIBLE_RE.lastIndex = 0;
  const found = INVISIBLE_RE.test(text);
  INVISIBLE_RE.lastIndex = 0;
  return found;
}

/** Wrap a value in Unicode isolates so it cannot reorder the surrounding sentence (right-to-left safety). */
export function isolate(value: string): string {
  return `${FSI}${value}${PDI}`;
}

/** Remove the isolates added by {@link isolate} (used in tests and for plain-text sharing). */
export function stripIsolates(text: string): string {
  return text.replace(/[⁨⁩]/g, '');
}

/**
 * Defang anything inside a sentence that a chat app could turn into a tappable
 * link: a dot between letters or digits becomes `[.]` and `://` becomes `[:]//`.
 * Used for text that mixes our words with untrusted names (a payee, a network name).
 */
export function defangText(text: string): string {
  return text.replace(/:\/\//g, '[:]//').replace(/(?<=[\p{L}\p{N}])\.(?=[\p{L}\p{N}])/gu, '[.]');
}

/**
 * "Defang" a link or host name so that messaging apps do not turn it into a
 * tappable link: `https://bad.example/x` becomes `hxxps://bad[.]example/x`.
 */
export function defang(link: string): string {
  const text = visible(link, { max: 400, oneLine: true });
  const m = /^([a-z][a-z0-9+.-]{0,31}):(\/\/)?/i.exec(text);
  if (!m) return text.replace(/\./g, '[.]');
  const scheme = (m[1] ?? '').replace(/^http(s?)$/i, 'hxxp$1');
  const rest = text.slice(m[0].length);
  if (!m[2]) return `${scheme}[:]${rest}`;
  const end = rest.search(/[/?#]/);
  const authority = end < 0 ? rest : rest.slice(0, end);
  const tail = end < 0 ? '' : rest.slice(end);
  return `${scheme}://${authority.replace(/\./g, '[.]')}${tail}`;
}
