// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Synthetic test inputs. Every made-up website uses a reserved example domain
// (example.com, *.example), and the scam-like texts are assembled from
// fragments at run time so that this file contains no ready-made lure that an
// antivirus scanner could object to.
//
// A few samples name the real, official address of a service (the Microsoft
// device sign-in page, Discord's and Steam's "log in with QR" addresses, the
// Play Store): the rules for those actions only fire on the real address.
// Every code, token, key and account in them is invented and works nowhere.

import { en, makeTranslator, type Translator } from '../../src/lib/i18n/index.ts';
import type { CheckOptions } from '../../src/lib/check.ts';

const join = (...parts: string[]): string => parts.join('');

export const t: Translator = makeTranslator(en);

/** Check options for English, pasted input. */
export const EN: CheckOptions = { locale: 'en', t, source: 'paste' };

export const MESSAGES = {
  /** Delivery-fee text with a link: the classic "pay a small fee" story. */
  parcel: join('Your parcel is on hold. Pay the customs fee of 2.99 within 24 hours or it will be returned: ', 'http://', 'post-delivery-fee.example/pay'),
  /** Account scare plus a sign-in link. */
  bank: join('ALERT: Your bank account has been suspended. Verify your identity now at ', 'https://', 'secure-login.example/verify', ' to avoid closure.'),
  /** Asks for a one-time code. */
  code: join('Hi, I sent a 6-digit code to your phone by mistake. ', 'Can you send me the code please? It is urgent.'),
  /** "New number" family scam. */
  family: join('Hi Mum, I dropped my phone, this is my new number. ', 'Can you send me 500 today? I will pay you back tomorrow.'),
  /** Ordinary message. */
  lunch: 'Hey, are we still on for lunch tomorrow at 1pm? Let me know if you want me to book a table.',
  /** Ordinary message with an ordinary link. */
  recipe: 'Here is the recipe I told you about: https://example.com/recipes/lentil-soup',
  /** A real device sign-in page, but sent inside a message. */
  deviceCode: join('IT support: to keep your mailbox, go to ', 'https://', 'microsoft.com/devicelogin', ' and enter the code ', 'ABCD-EFGH'),
} as const;

export const LINKS = {
  plain: 'https://example.com/',
  lookalike: join('https://', 'paypa1', '.example/signin'),
  /** Cyrillic "a" in a brand name, as browsers store it. */
  homograph: 'https://xn--pple-43d.example/login',
  userInfo: 'https://example.com@login.example.net/x',
  deviceCode: join('https://', 'microsoft.com/devicelogin'),
} as const;

/** CRC-16/CCITT-FALSE, as used by EMVCo payment codes. */
export function crc16(data: string): string {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= (data.charCodeAt(i) & 0xff) << 8;
    for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const tlv = (tag: string, value: string): string => `${tag}${String(value.length).padStart(2, '0')}${value}`;

/** Build an EMVCo merchant payment payload with a valid checksum. */
export function emvPayload(o: { gui: string; merchant: string; city: string; currency: string; amount?: string }): string {
  let p = tlv('00', '01') + tlv('01', o.amount ? '12' : '11') + tlv('26', tlv('00', o.gui) + tlv('01', 'test-key@example.org')) + tlv('52', '0000') + tlv('53', o.currency);
  if (o.amount) p += tlv('54', o.amount);
  p += `${tlv('58', 'BR')}${tlv('59', o.merchant)}${tlv('60', o.city)}${tlv('62', tlv('05', '***'))}6304`;
  return p + crc16(p);
}

const B64 = 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0NTY3ODkwMTIzNA==';
const BACKSLASH = String.fromCharCode(92);

/** One QR payload per kind the app explains. All values are made up. */
export const QR = {
  whatsapp: `2@${B64.slice(0, 40)},${B64.slice(0, 44)},${B64.slice(4, 48)},${B64.slice(0, 24)}`,
  signal: 'sgnl://linkdevice?uuid=0f8fad5b-d9cb-469f-a165-70867728950e&pub_key=BQXm5Tn0N1gk3w2lQ7Rk9v0p4ZxYcVbNmAsDfGhJkLqW',
  telegram: 'tg://login?token=AQJ4mD3example0token0value',
  discord: 'https://discord.com/ra/abcDEF123456example',
  steam: 'https://s.team/q/1/1234567890123',
  walletConnect: 'wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn&symKey=587d5484ce2a2a6ee3ba1962fdd7e8588e06200c46823bd18fbd67def96ad303',
  upi: 'upi://pay?pa=shopkeeper@examplebank&pn=Example%20Store&am=499.00&cu=INR&tn=Order%20123',
  upiNoAmount: 'upi://pay?pa=shopkeeper@examplebank&pn=Example%20Store',
  upiLure: 'upi://pay?pa=someone@examplebank&pn=Refund%20Desk&am=1.00&cu=INR&tn=Cashback%20refund%20claim',
  upiMandate: 'upi://mandate?pa=sub@examplebank&pn=Example%20Subscriptions&am=999',
  pix: emvPayload({ gui: 'br.gov.bcb.pix', merchant: 'LOJA EXEMPLO', city: 'SAO PAULO', amount: '25.50', currency: '986' }),
  emvNoAmount: emvPayload({ gui: 'A000000677010111', merchant: 'EXAMPLE CAFE', city: 'BANGKOK', currency: '764' }),
  emvBadChecksum: `${emvPayload({ gui: 'br.gov.bcb.pix', merchant: 'LOJA EXEMPLO', city: 'SAO PAULO', amount: '25.50', currency: '986' }).slice(0, -4)}0000`,
  wifi: 'WIFI:T:WPA;S:Cafe Guest;P:coffee1234;;',
  wifiOpen: 'WIFI:T:nopass;S:Free Airport WiFi;;',
  wifiEscaped: `WIFI:T:WPA;S:Home${BACKSLASH};Net;P:p${BACKSLASH}:ass${BACKSLASH};word;H:true;;`,
  wifiEnterprise: 'WIFI:T:WPA2-EAP;S:CorpNet;E:PEAP;I:user;;',
  deviceCode: LINKS.deviceCode,
  deviceCodePrefilled: join('https://', 'login.microsoftonline.com/common/oauth2/deviceauth?otc=ABCD1234'),
  apk: 'https://downloads.example/files/BankingApp_v2.apk',
  iosProfile: 'https://profiles.example/vpn.mobileconfig',
  iosEnterprise: 'itms-services://?action=download-manifest&url=https://apps.example/manifest.plist',
  plainUrl: 'https://example.com/menu',
  bareDomain: 'example.org/path',
  lookalike: LINKS.lookalike,
  text: 'Table 12 - thank you for visiting!',
  tel: 'tel:+15555550123',
  sms: 'smsto:+15555550123:JOIN',
  mailto: 'mailto:hello@example.org?subject=Hi',
  vcard: 'BEGIN:VCARD\nVERSION:3.0\nFN:Example Person\nTEL:+15555550123\nEND:VCARD',
  otp: 'otpauth://totp/Example:alice@example.org?secret=JBSWY3DPEHPK3PXP&issuer=Example',
  otpExport: 'otpauth-migration://offline?data=CiQKCkhlbGxvId6tvu8SBWFsaWNlGgdFeGFtcGxlIAEoATACEAEYASAA',
  authenticator: 'phonefactor://activate_account?code=123456789&url=https://mobileappcommunicator.auth.microsoft.com/activate/1',
  bitcoin: 'bitcoin:bc1qexampleaddress0000000000000000000000?amount=0.01',
  ethApprove: 'ethereum:0x0000000000000000000000000000000000000001@1/approve?address=0x0000000000000000000000000000000000000002&uint256=1000',
  solanaRequest: 'solana:https%3A%2F%2Fpay.example%2Fapi%2Ftx',
  walletDapp: 'https://metamask.app.link/dapp/swap.example/claim',
  market: 'market://details?id=com.example.app',
  playStore: 'https://play.google.com/store/apps/details?id=com.example.app',
  intent: 'intent://scan/#Intent;scheme=zxing;package=com.example.app;end',
  geo: 'geo:48.8584,2.2945',
  telegramProxy: 'tg://proxy?server=proxy.example&port=443&secret=abc',
  unknownScheme: 'someapp://do/thing?x=1',
  script: join('java', 'script:', 'alert(1)'),
  dataPage: join('data:', 'text/html,', '<h1>hi</h1>'),
  empty: '',
} as const;
