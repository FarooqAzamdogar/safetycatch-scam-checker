// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Finding links in untrusted text, removing duplicates, and preparing a link
// for safe display: the registrable domain is shown prominently, the decoded
// (Unicode) form sits next to the real (Punycode) form, and every piece is
// sanitised and capped.

import { extractUrls, registrableDomain, toUnicodeHost } from 'actionguard-engine';
import { stripInvisible, visible } from './text.ts';

/** At most this many links are checked one by one. More than that is reported as a partial check. */
export const MAX_LINKS = 10;

/** App-only link schemes we look for inside messages (the engine's extractor only finds web links). */
export const APP_LINK_SCHEMES: readonly string[] = [
  'sgnl', 'tsdevice', 'tg', 'upi', 'otpauth', 'otpauth-migration', 'intent', 'itms-services', 'phonefactor',
  'wc', 'ethereum', 'bitcoin', 'solana',
];

/** Schemes from {@link APP_LINK_SCHEMES} that are written without `//` (wallet links). */
const SLASHLESS_APP_SCHEMES: readonly string[] = ['wc', 'ethereum', 'bitcoin', 'solana'];

/** At most this many app links are taken from one message. */
export const MAX_APP_LINKS = 3;

const HAS_SCHEME_RE = /^[a-z][a-z0-9+.-]{0,31}:\/\//i;
// One bounded character class after the scheme: linear time, no backtracking traps.
// Wallet links have no "//", so they need a longer body to count (avoids matching "wc: closed").
const LINK_BODY = '[^\\s<>"\'`\\u00a0]';
const APP_LINK_RE = new RegExp(
  `(?<![a-z0-9+.-])(?:(?:${APP_LINK_SCHEMES.filter((s) => !SLASHLESS_APP_SCHEMES.includes(s)).join('|')})://${LINK_BODY}{2,2048}|(?:${SLASHLESS_APP_SCHEMES.join('|')}):${LINK_BODY}{16,2048})`,
  'gi',
);

/** A link found in text. */
export interface FoundLink {
  /** Absolute URL that is analysed and that would be opened. Bare domains get `https://`. */
  url: string;
  /** Exactly as written in the text. */
  raw: string;
  /** Position in the text. */
  index: number;
  /** False when the text had no scheme (`example.com/a`, `www.example.com`). */
  hadScheme: boolean;
}

/** Result of {@link findLinks}. */
export interface FoundLinks {
  links: FoundLink[];
  /** True when the text held more distinct links than `limit`. */
  more: boolean;
}

/**
 * Comparison key for a URL: scheme and host in lower case, default port and
 * empty path normalised. The path, query and fragment keep their case because
 * they can matter. Unparseable input is compared as trimmed text.
 */
export function linkKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.username || u.password ? `${u.username}:${u.password}@` : ''}${u.host}${u.pathname}${u.search}${u.hash}`;
  } catch {
    return url.trim();
  }
}

function keyWithoutScheme(url: string): string {
  const key = linkKey(url);
  const i = key.indexOf('//');
  return i < 0 ? key : key.slice(i + 2);
}

/**
 * Remove duplicate links. Two spellings of the same address count once
 * (`HTTPS://Example.com` and `https://example.com/`), and a link written
 * without a scheme is dropped when the same address also appears with one.
 */
export function dedupeLinks(links: readonly FoundLink[]): FoundLink[] {
  const explicit = new Set(links.filter((l) => l.hadScheme).map((l) => keyWithoutScheme(l.url)));
  const seen = new Set<string>();
  const out: FoundLink[] = [];
  for (const link of links) {
    if (!link.hadScheme && explicit.has(keyWithoutScheme(link.url))) continue;
    const key = linkKey(link.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(link);
  }
  return out;
}

/**
 * Find web links in free text using the engine's extractor, then normalise and
 * de-duplicate them. A link written without a scheme is treated as `https://`,
 * which is what current browsers try first.
 */
export function findLinks(text: string, limit: number = MAX_LINKS): FoundLinks {
  const ask = limit * 4 + 2;
  const found = extractUrls(text, ask);
  const links: FoundLink[] = found.map((f) => {
    const hadScheme = HAS_SCHEME_RE.test(f.raw);
    return { url: hadScheme ? f.url : `https://${f.raw}`, raw: f.raw, index: f.index, hadScheme };
  });
  const unique = dedupeLinks(links);
  return { links: unique.slice(0, limit), more: unique.length > limit || found.length >= ask };
}

/**
 * Find app links such as `tg://login?...` or `sgnl://linkdevice?...` inside a
 * message. Scammers send these as "tap to verify" links; the engine's
 * extractor only returns web links, so the app looks for them itself.
 */
export function findAppLinks(text: string, limit: number = MAX_APP_LINKS): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  APP_LINK_RE.lastIndex = 0;
  const source = text.length > 100_000 ? text.slice(0, 100_000) : text;
  let m: RegExpExecArray | null;
  while ((m = APP_LINK_RE.exec(source)) !== null && out.length < limit) {
    const raw = m[0].replace(/[.,;:!?)\]}>]+$/, '');
    if (raw.length < 6 || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  APP_LINK_RE.lastIndex = 0;
  return out;
}

/** The scheme of a link in lower case without the colon, or '' when there is none. */
export function schemeOf(text: string): string {
  // Browsers ignore leading spaces and control characters and remove tabs and
  // line breaks before reading the scheme, so we do the same before judging it.
  const cleaned = text.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+/, '');
  const m = /^([a-z][a-z0-9+.-]{0,31}):/i.exec(cleaned);
  if (!m) return '';
  // "example.com:8080/path" is a host and a port, not a scheme.
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+:\d{1,5}(?:[/?#]|$)/i.test(cleaned)) return '';
  return m[1]?.toLowerCase() ?? '';
}

/**
 * True when the whole text is one link and nothing else: a web address with or
 * without a scheme, or a `scheme://...` / known app link without spaces.
 */
export function isSingleLink(text: string): boolean {
  const t = text.trim();
  if (t.length === 0 || t.length > 4096 || /\s/.test(t)) return false;
  const scheme = schemeOf(t);
  if (scheme) {
    if (t.slice(scheme.length + 1).startsWith('//')) return true;
    return SCHEMES_WITHOUT_SLASHES.has(scheme);
  }
  const found = extractUrls(t, 2);
  return found.length === 1 && found[0]?.raw === t;
}

const SCHEMES_WITHOUT_SLASHES: ReadonlySet<string> = new Set([
  'mailto', 'tel', 'sms', 'smsto', 'geo', 'javascript', 'vbscript', 'data', 'blob', 'file', 'wc', 'bitcoin', 'ethereum', 'solana',
  'litecoin', 'dogecoin', 'monero', 'tron', 'upi', 'intent', 'market', 'search-ms', 'ms-msdt',
]);

/** A link prepared for display. Every string is sanitised and safe to place with `textContent`. */
export interface LinkView {
  /** The link as it will be shown (sanitised, capped). */
  shown: string;
  /** Absolute URL to open, or null when it could not be parsed. Never use for display. */
  href: string | null;
  /** Scheme in lower case without the colon (`https`). */
  scheme: string;
  /** Host in its real ASCII form (`xn--...` for international names). '' when there is none. */
  host: string;
  /** The registrable domain ("the website"), in its real ASCII form. Falls back to the host. */
  domain: string;
  /** Decoded form of {@link domain} when it is an international (Punycode) name, else null. */
  domainUnicode: string | null;
  /** Decoded form of the whole host when any part of it is Punycode, else null. */
  hostUnicode: string | null;
  /** True when the host is a numeric address instead of a name. */
  isIp: boolean;
  /** True when the link uses the misleading `name@host` form. */
  hasUserInfo: boolean;
  /** The link split around the registrable domain, for highlighting. */
  parts: { before: string; domain: string; after: string };
}

const PART_CAP = 220;

/**
 * Prepare a link for display. `raw` is what the person wrote (shown as the
 * full link); `url` is the absolute form that was analysed.
 */
export function describeLink(url: string, raw: string = url): LinkView {
  const shown = visible(raw, { max: 500, oneLine: true });
  const empty: LinkView = {
    shown,
    href: null,
    scheme: schemeOf(url),
    host: '',
    domain: '',
    domainUnicode: null,
    hostUnicode: null,
    isIp: false,
    hasUserInfo: false,
    parts: { before: '', domain: '', after: shown },
  };
  let u: URL;
  try {
    // The engine removes invisible characters before it reads a link; do the
    // same so that the address we would open is the address that was checked.
    u = new URL(stripInvisible(url).trim());
  } catch {
    return empty;
  }
  const scheme = u.protocol.slice(0, -1).toLowerCase();
  const host = u.hostname.toLowerCase();
  // Only web links have a meaningful "website" part. App links (tg://, upi://...) are shown whole.
  if ((scheme !== 'http' && scheme !== 'https') || host.length === 0) return { ...empty, href: u.href, scheme };

  const isIp = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) || host.startsWith('[');
  const domain = (isIp ? null : registrableDomain(host)) ?? host;
  const hostUni = isIp ? { unicode: host, hadPunycode: false, invalid: false } : toUnicodeHost(host);
  const domainUni = isIp ? { unicode: domain, hadPunycode: false, invalid: false } : toUnicodeHost(domain);
  const subdomain = host !== domain && host.endsWith(`.${domain}`) ? host.slice(0, host.length - domain.length) : '';
  const userInfo = u.username || u.password ? `${u.username}${u.password ? `:${u.password}` : ''}@` : '';
  const tail = `${u.port ? `:${u.port}` : ''}${u.pathname === '/' && !u.search && !u.hash ? '' : u.pathname}${u.search}${u.hash}`;
  return {
    shown,
    href: u.href,
    scheme,
    host,
    domain,
    domainUnicode: domainUni.hadPunycode && !domainUni.invalid && domainUni.unicode !== domain ? visible(domainUni.unicode, { max: 120, oneLine: true }) : null,
    hostUnicode: hostUni.hadPunycode && !hostUni.invalid && hostUni.unicode !== host ? visible(hostUni.unicode, { max: 200, oneLine: true }) : null,
    isIp,
    hasUserInfo: userInfo.length > 0,
    parts: {
      before: visible(`${u.protocol}//${userInfo}${subdomain}`, { max: PART_CAP, oneLine: true }),
      domain: visible(domain, { max: PART_CAP, oneLine: true }),
      after: visible(tail, { max: PART_CAP * 2, oneLine: true }),
    },
  };
}
