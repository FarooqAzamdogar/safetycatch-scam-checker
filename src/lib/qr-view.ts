// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// "What this QR code does": turns the engine's verdict for a decoded payload
// into one plain sentence plus a few facts (who gets paid, which network,
// which app). The same view is used for app links found inside messages.
//
// Everything a payload contains is hostile input. Every value returned here
// has been passed through `visible()` and must be placed with `textContent`.

import type { Finding, Verdict } from 'safetycatch-engine';
import type { Translator } from './i18n/index.ts';
import { describeLink, schemeOf } from './links.ts';
import { stripInvisible, visible } from './text.ts';

/** What kind of action a payload asks for. */
export type PayloadKind =
  | 'device-link'
  | 'wallet-connect'
  | 'crypto-approval'
  | 'crypto-request'
  | 'crypto-payment'
  | 'wallet-dapp'
  | 'payment'
  | 'payment-mandate'
  | 'wifi'
  | 'sign-in-code'
  | 'app-consent'
  | 'app-file'
  | 'ios-profile'
  | 'ios-enterprise-app'
  | 'app-store'
  | 'app-link'
  | 'telegram-proxy'
  | 'otp-setup'
  | 'otp-export'
  | 'authenticator'
  | 'phone'
  | 'sms'
  | 'email'
  | 'contact'
  | 'location'
  | 'link'
  | 'text'
  | 'empty'
  | 'danger';

/** One labelled detail of a payload. */
export interface Fact {
  label: string;
  value: string;
  /** Show in a fixed-width, left-to-right box (addresses, identifiers). */
  code?: boolean;
  /** Hide behind a "Show" button (passwords). */
  secret?: boolean;
}

/** Plain-language description of a decoded payload. */
export interface PayloadView {
  kind: PayloadKind;
  /** One sentence: what scanning or opening this does. */
  does: string;
  facts: Fact[];
  /** Extra advice for this kind (for example: scan it from inside the real app). */
  hint?: string;
  /** True when SafetyCatch refuses to open this, whatever the address looks like. */
  neverOpen: boolean;
  /** True when a normal scanner would open or start something for this payload. */
  opensSomething: boolean;
  /** The web address in the payload, normalised, when it is a web link. */
  url?: string;
  /** The payload itself, sanitised and capped, for the details section. */
  content: string;
}

/** Options for {@link describePayload}. */
export interface DescribeOptions {
  /** The link analyzer rated this scheme medium or worse (`javascript:`, `data:`, `file:`...). */
  dangerous?: boolean;
}

function rec(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function show(value: unknown, max = 120): string {
  return visible(typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '', { max, oneLine: true });
}

function queryOf(payload: string): URLSearchParams {
  const q = payload.indexOf('?');
  try {
    return new URLSearchParams(q >= 0 ? payload.slice(q + 1, q + 1 + 8192) : '');
  } catch {
    return new URLSearchParams('');
  }
}

/** Parsed `WIFI:` payload. */
export interface WifiInfo {
  ssid: string;
  password: string;
  security: string;
  hidden: boolean;
}

/** Parse a `WIFI:T:WPA;S:name;P:pass;H:true;;` payload (backslash escapes `;`, `:`, `,`, `\`). */
export function parseWifi(payload: string): WifiInfo {
  const fields: Record<string, string> = {};
  const body = payload.replace(/^\s*wifi:/i, '');
  let key = '';
  let value = '';
  let inValue = false;
  const limit = Math.min(body.length, 4096);
  for (let i = 0; i < limit; i++) {
    const ch = body[i] ?? '';
    if (ch === '\\' && i + 1 < limit) {
      if (inValue) value += body[i + 1] ?? '';
      else key += body[i + 1] ?? '';
      i++;
      continue;
    }
    if (!inValue) {
      if (ch === ':') {
        inValue = true;
        value = '';
      } else if (ch !== ';') key += ch;
      continue;
    }
    if (ch === ';') {
      if (key) fields[key.trim().toUpperCase()] = value;
      key = '';
      value = '';
      inValue = false;
    } else value += ch;
  }
  if (inValue && key) fields[key.trim().toUpperCase()] = value;
  return {
    ssid: fields['S'] ?? '',
    password: fields['P'] ?? '',
    security: (fields['T'] ?? '').toUpperCase(),
    hidden: (fields['H'] ?? '').toLowerCase() === 'true',
  };
}

/**
 * The web address a QR payload points to, in the absolute form the engine
 * analysed (invisible characters removed, `http://` added to a bare domain).
 * Returns undefined when the payload is not a web link.
 */
export function payloadWebUrl(payload: string): string | undefined {
  const text = stripInvisible(payload).trim();
  if (text.length === 0 || text.length > 8192 || /\s/.test(text)) return undefined;
  const scheme = schemeOf(text);
  const explicit = scheme === 'http' || scheme === 'https';
  if (!explicit && scheme !== '') return undefined;
  try {
    const u = new URL(explicit ? text : `http://${text}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    // A bare word is only a web address when it has a dot ("example.com/a").
    return u.hostname.length > 0 && (explicit || u.hostname.includes('.')) ? u.href : undefined;
  } catch {
    return undefined;
  }
}

function amountText(amount: unknown, currency: unknown): string {
  const a = show(amount, 32);
  if (a === '') return '';
  const c = show(currency, 8);
  return c === '' ? a : `${a} ${c}`;
}

/**
 * Describe a payload in plain language.
 * @param payload  the decoded text exactly as scanned
 * @param verdict  result of the engine's `analyzeQrPayload` (localised or not)
 * @param t        the app's translator
 */
export function describePayload(payload: string, verdict: Verdict, t: Translator, options: DescribeOptions = {}): PayloadView {
  const findings: readonly Finding[] = verdict.findings ?? [];
  const meta = verdict.meta ?? {};
  const type = typeof meta['type'] === 'string' ? meta['type'] : '';
  const find = (id: string): Finding | undefined => findings.find((f) => f.ruleId === id);
  const param = (f: Finding | undefined, name: string, max = 80): string => show(f?.params?.[name], max);
  const scheme = schemeOf(payload);
  const content = visible(payload, { max: 600 });
  const url = type === 'url' || type === 'device-link' || type === 'crypto' ? payloadWebUrl(payload) : undefined;
  const base = (kind: PayloadKind, does: string, facts: Fact[], extra: Partial<PayloadView> = {}): PayloadView => ({
    kind,
    does,
    facts: facts.filter((f) => f.value !== ''),
    neverOpen: false,
    opensSomething: true,
    content,
    ...(url ? { url } : {}),
    ...extra,
  });
  let f: Finding | undefined;

  if ((f = find('qr.device-link'))) {
    const app = param(f, 'app', 40) || 'app';
    return base('device-link', t('qr.does.deviceLink', { app }), [{ label: t('fact.app'), value: app }], { neverOpen: true, hint: t('advice.ownScanner', { app }) });
  }
  if ((f = find('qr.crypto-approval'))) {
    const crypto = rec(meta['crypto']);
    return base('crypto-approval', t('qr.does.cryptoApproval'), [
      { label: t('fact.action'), value: param(f, 'method', 40), code: true },
      { label: t('fact.address'), value: show(crypto?.['address'], 100), code: true },
    ], { neverOpen: true });
  }
  if (find('qr.walletconnect')) return base('wallet-connect', t('qr.does.walletConnect'), [], { neverOpen: url === undefined });
  if ((f = find('qr.crypto-transaction-request'))) {
    return base('crypto-request', t('qr.does.cryptoRequest'), [{ label: t('fact.website'), value: param(f, 'host', 100), code: true }], { neverOpen: true });
  }
  if ((f = find('qr.crypto-payment'))) {
    const coin = param(f, 'coin', 24) || 'crypto';
    return base('crypto-payment', t('qr.does.cryptoPay', { coin }), [
      { label: t('fact.coin'), value: coin },
      { label: t('fact.address'), value: param(f, 'address', 120), code: true },
      { label: t('fact.amount'), value: param(f, 'amount', 40).replace(/^\(|\)$/g, '') },
    ], { neverOpen: true });
  }
  if ((f = find('qr.wallet-dapp'))) return base('wallet-dapp', t('qr.does.walletDapp'), [{ label: t('fact.website'), value: param(f, 'target', 100), code: true }]);

  const upi = rec(meta['upi']);
  if (upi && (find('qr.upi-mandate') || find('qr.upi-pay'))) {
    const payee = show(upi['payee'], 80) || show(upi['vpa'], 80);
    const amount = amountText(upi['amount'], queryOf(payload).get('cu') ?? 'INR');
    const facts: Fact[] = [
      { label: t('fact.payee'), value: payee },
      { label: t('fact.payId'), value: show(upi['vpa'], 80), code: true },
      { label: t('fact.amount'), value: amount || t('fact.amountOpen') },
      { label: t('fact.note'), value: show(upi['note'], 120) },
      { label: t('fact.system'), value: 'UPI' },
    ];
    if (find('qr.upi-mandate')) return base('payment-mandate', t('qr.does.mandate', { payee }), facts);
    return base('payment', amount ? t('qr.does.payAmount', { amount, payee }) : t('qr.does.pay', { payee }), facts);
  }
  const emv = rec(meta['emv']);
  if (emv && find('qr.emv-payment')) {
    const payee = show(emv['merchant'], 80) || '?';
    const amount = amountText(emv['amount'], emv['currency']);
    return base('payment', amount ? t('qr.does.payAmount', { amount, payee }) : t('qr.does.pay', { payee }), [
      { label: t('fact.payee'), value: payee },
      { label: t('fact.city'), value: show(emv['city'], 60) },
      { label: t('fact.amount'), value: amount || t('fact.amountOpen') },
      { label: t('fact.system'), value: show(emv['scheme'], 24) },
      { label: t('fact.checksum'), value: emv['crcValid'] === true ? t('fact.checksumOk') : t('fact.checksumBad') },
    ], { opensSomething: false });
  }
  if (type === 'wifi') {
    const wifi = parseWifi(payload);
    const ssid = show(wifi.ssid, 64);
    const open = wifi.security === '' || wifi.security === 'NOPASS';
    return base('wifi', t('qr.does.wifi', { ssid }), [
      { label: t('fact.network'), value: ssid },
      { label: t('fact.security'), value: open ? t('fact.securityNone') : show(wifi.security, 24) },
      { label: t('fact.hidden'), value: wifi.hidden ? t('fact.yes') : '' },
      { label: t('fact.password'), value: show(wifi.password, 128), secret: true, code: true },
    ], { opensSomething: false });
  }
  if (find('qr.otp-export')) return base('otp-export', t('qr.does.otpExport'), [], { neverOpen: true });
  if (find('qr.authenticator-enrol')) return base('authenticator', t('qr.does.authenticator'), [], { neverOpen: true });
  if ((f = find('qr.otp-enrolment'))) {
    const account = param(f, 'account', 100);
    return base('otp-setup', t('qr.does.otpSetup', { account }), [{ label: t('fact.account'), value: account }], { neverOpen: true });
  }
  if ((f = find('qr.apk-download'))) {
    const file = param(f, 'file', 80);
    return base('app-file', t('qr.does.appFile', { file }), [{ label: t('fact.file'), value: file, code: true }]);
  }
  if (find('qr.ios-profile')) return base('ios-profile', t('qr.does.iosProfile'), []);
  if (find('qr.ios-enterprise-app')) return base('ios-enterprise-app', t('qr.does.iosEnterprise'), [], { neverOpen: true });
  if ((f = find('qr.telegram-proxy'))) return base('telegram-proxy', t('qr.does.telegramProxy'), [{ label: t('fact.website'), value: param(f, 'host', 100), code: true }], { neverOpen: url === undefined });
  if ((f = find('auth.device-code'))) {
    const provider = param(f, 'provider', 40);
    return base('sign-in-code', t('qr.does.signInCode', { provider }), [{ label: t('fact.service'), value: provider }]);
  }
  if ((f = find('auth.oauth.consent'))) {
    const provider = param(f, 'provider', 40);
    return base('app-consent', t('qr.does.consent', { provider }), [{ label: t('fact.service'), value: provider }]);
  }
  if ((f = find('qr.app-store'))) return base('app-store', t('qr.does.appStore'), [{ label: t('fact.app'), value: param(f, 'target', 100), code: true }]);
  if ((f = find('qr.android-intent'))) {
    const target = param(f, 'target', 100);
    return base('app-link', t('qr.does.appLink', { scheme: target }), [{ label: t('fact.app'), value: target, code: true }], { neverOpen: true });
  }
  if ((f = find('qr.app-link'))) {
    const name = param(f, 'scheme', 40) || scheme;
    if (options.dangerous) return base('danger', t('qr.does.danger'), [], { neverOpen: true });
    return base('app-link', t('qr.does.appLink', { scheme: name }), [{ label: t('fact.app'), value: name, code: true }], { neverOpen: true });
  }
  if ((f = find('qr.phone-call'))) {
    const number = param(f, 'number', 40);
    return base('phone', t('qr.does.phone', { number }), [{ label: t('fact.number'), value: number, code: true }]);
  }
  if ((f = find('qr.send-sms'))) {
    const number = param(f, 'number', 40);
    const afterScheme = payload.slice(scheme.length + 1);
    const body = queryOf(payload).get('body') ?? (/^[^:?]*:/.test(afterScheme) ? afterScheme.slice(afterScheme.indexOf(':') + 1) : '');
    return base('sms', t('qr.does.sms', { number }), [
      { label: t('fact.number'), value: number, code: true },
      { label: t('fact.messageText'), value: show(body, 200) },
    ]);
  }
  if ((f = find('qr.send-email'))) {
    const address = param(f, 'address', 100);
    return base('email', t('qr.does.email', { address }), [
      { label: t('fact.to'), value: address, code: true },
      { label: t('fact.note'), value: show(queryOf(payload).get('subject') ?? '', 120) },
    ]);
  }
  if (find('qr.contact-card')) {
    const tel = /(?:^|[\n;])TEL[^:\n]{0,40}:([^\n;]{3,40})/i.exec(payload)?.[1] ?? '';
    return base('contact', t('qr.does.contact'), [{ label: t('fact.number'), value: show(tel, 40), code: true }], { opensSomething: false });
  }
  if (type === 'location') {
    const place = payload.slice(scheme.length + 1).split(/[?;]/)[0] ?? '';
    return base('location', t('qr.does.location'), [{ label: t('fact.place'), value: show(place.replace(',', ', '), 60), code: true }]);
  }
  if (type === 'empty' || payload.trim() === '') return base('empty', t('qr.does.empty'), [], { opensSomething: false });
  if (url !== undefined) {
    const link = describeLink(url);
    return base('link', t('qr.does.link', { domain: link.domain || link.shown }), []);
  }
  if (options.dangerous) return base('danger', t('qr.does.danger'), [], { neverOpen: true });
  // A "scheme:rest" payload without spaces that the engine read as text is still an app link.
  if (scheme !== '' && !/\s/.test(payload.trim())) {
    return base('app-link', t('qr.does.appLink', { scheme: show(scheme, 40) }), [{ label: t('fact.app'), value: show(scheme, 40), code: true }], { neverOpen: true });
  }
  return base('text', t('qr.does.text'), [], { opensSomething: false });
}
