// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// "What this QR code does": the view-model for every kind of payload.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkQr, type CheckResult } from '../src/lib/check.ts';
import { type Fact, parseWifi, payloadWebUrl } from '../src/lib/qr-view.ts';
import { stripIsolates } from '../src/lib/text.ts';
import { EN, QR, t } from './helpers/samples.ts';

const scan = (payload: string): CheckResult => checkQr(payload, { ...EN, source: 'camera' });
const fact = (r: CheckResult, labelKey: Parameters<typeof t>[0]): Fact | undefined => r.payload?.facts.find((f) => f.label === t(labelKey));
const does = (r: CheckResult): string => stripIsolates(r.payload?.does ?? '');

describe('QR codes that link a device to an account', () => {
  for (const [name, app] of [['whatsapp', 'WhatsApp'], ['signal', 'Signal'], ['telegram', 'Telegram'], ['discord', 'Discord'], ['steam', 'Steam']] as const) {
    test(`${app}: critical, named, never opened from here`, () => {
      const r = scan(QR[name]);
      assert.equal(r.kind, 'qr');
      assert.equal(r.display, 'critical');
      assert.equal(r.payload?.kind, 'device-link');
      assert.equal(does(r), `Links a new device to your ${app} account`);
      assert.equal(fact(r, 'fact.app')?.value, app);
      assert.equal(r.payload?.neverOpen, true);
      assert.equal(r.open, null);
      assert.ok(r.links.every((l) => l.open === null && l.refused), 'even a web address is not offered for opening');
      assert.ok(r.payload?.hint?.includes(app));
      assert.ok(r.advice.length > 0);
    });
  }

  test('web-based device-link codes still show which website they use', () => {
    assert.equal(scan(QR.discord).links[0]?.view.domain, 'discord.com');
    assert.equal(scan(QR.signal).links.length, 0);
    assert.equal(scan(QR.signal).refused, true);
  });
});

describe('QR codes for crypto wallets', () => {
  test('WalletConnect: connects your wallet (high)', () => {
    const r = scan(QR.walletConnect);
    assert.equal(r.payload?.kind, 'wallet-connect');
    assert.equal(r.display, 'high');
    assert.equal(does(r), 'Connects your crypto wallet to a website');
    assert.equal(r.open, null);
    assert.equal(r.refused, true);
  });

  test('token approval: critical', () => {
    const r = scan(QR.ethApprove);
    assert.equal(r.payload?.kind, 'crypto-approval');
    assert.equal(r.display, 'critical');
    assert.equal(fact(r, 'fact.action')?.value, 'approve');
  });

  test('payment request: shows coin, address and amount', () => {
    const r = scan(QR.bitcoin);
    assert.equal(r.payload?.kind, 'crypto-payment');
    assert.equal(does(r), 'Asks your crypto wallet to send bitcoin');
    assert.equal(fact(r, 'fact.address')?.value, 'bc1qexampleaddress0000000000000000000000');
    assert.equal(fact(r, 'fact.amount')?.value, '0.01');
  });

  test('transaction request and wallet browser links', () => {
    assert.equal(scan(QR.solanaRequest).payload?.kind, 'crypto-request');
    assert.equal(fact(scan(QR.solanaRequest), 'fact.website')?.value, 'pay.example');
    const dapp = scan(QR.walletDapp);
    assert.equal(dapp.payload?.kind, 'wallet-dapp');
    assert.equal(dapp.links[0]?.view.domain, 'app.link');
  });
});

describe('QR codes that ask for a payment', () => {
  test('UPI: who gets paid and how much', () => {
    const r = scan(QR.upi);
    assert.equal(r.payload?.kind, 'payment');
    assert.equal(does(r), 'Asks you to pay 499.00 INR to Example Store');
    assert.equal(fact(r, 'fact.payee')?.value, 'Example Store');
    assert.equal(fact(r, 'fact.payId')?.value, 'shopkeeper@examplebank');
    assert.equal(fact(r, 'fact.note')?.value, 'Order 123');
    assert.equal(r.display, 'low');
    assert.deepEqual(r.open, { href: QR.upi, target: 'app', friction: 'confirm' });
  });

  test('UPI without an amount says the amount is open', () => {
    const r = scan(QR.upiNoAmount);
    assert.equal(does(r), 'Asks you to pay Example Store');
    assert.equal(fact(r, 'fact.amount')?.value, t('fact.amountOpen'));
  });

  test('UPI "you will receive money" lure is high risk and opening needs the deliberate step', () => {
    const r = scan(QR.upiLure);
    assert.equal(r.display, 'high');
    assert.equal(r.reasons[0]?.id, 'qr.upi-receive-lure');
    assert.equal(r.open?.friction, 'deliberate');
  });

  test('UPI mandate: repeating payments', () => {
    const r = scan(QR.upiMandate);
    assert.equal(r.payload?.kind, 'payment-mandate');
    assert.equal(does(r), 'Lets Example Subscriptions take money from your account again and again');
    assert.equal(r.display, 'high');
  });

  test('Pix (EMV): merchant, city, amount, system and checksum', () => {
    const r = scan(QR.pix);
    assert.equal(r.payload?.kind, 'payment');
    assert.equal(does(r), 'Asks you to pay 25.50 BRL to LOJA EXEMPLO');
    assert.equal(fact(r, 'fact.city')?.value, 'SAO PAULO');
    assert.equal(fact(r, 'fact.system')?.value, 'Pix');
    assert.equal(fact(r, 'fact.checksum')?.value, t('fact.checksumOk'));
    assert.equal(r.open, null);
    assert.equal(r.refused, false, 'a payment string is not something a scanner opens');
  });

  test('EMV without an amount, another scheme', () => {
    const r = scan(QR.emvNoAmount);
    assert.equal(does(r), 'Asks you to pay EXAMPLE CAFE');
    assert.equal(fact(r, 'fact.system')?.value, 'PromptPay');
  });

  test('EMV with a wrong checksum is flagged', () => {
    const r = scan(QR.emvBadChecksum);
    assert.equal(r.display, 'medium');
    assert.equal(fact(r, 'fact.checksum')?.value, t('fact.checksumBad'));
  });
});

describe('Wi-Fi QR codes', () => {
  test('network name, protection and a hidden password', () => {
    const r = scan(QR.wifi);
    assert.equal(r.payload?.kind, 'wifi');
    assert.equal(does(r), 'Adds the Wi-Fi network “Cafe Guest” to your phone');
    assert.equal(fact(r, 'fact.security')?.value, 'WPA');
    assert.deepEqual(fact(r, 'fact.password'), { label: t('fact.password'), value: 'coffee1234', secret: true, code: true });
    assert.equal(r.open, null);
    assert.equal(r.refused, false);
  });

  test('open network', () => {
    const r = scan(QR.wifiOpen);
    assert.equal(fact(r, 'fact.security')?.value, t('fact.securityNone'));
    assert.equal(fact(r, 'fact.password'), undefined);
  });

  test('escaped characters and hidden networks', () => {
    assert.deepEqual(parseWifi(QR.wifiEscaped), { ssid: 'Home;Net', password: 'p:ass;word', security: 'WPA', hidden: true });
    assert.equal(fact(scan(QR.wifiEscaped), 'fact.hidden')?.value, t('fact.yes'));
  });

  test('enterprise network is medium', () => {
    assert.equal(scan(QR.wifiEnterprise).display, 'medium');
  });

  test('parser survives nonsense', () => {
    for (const bad of ['WIFI:', 'WIFI:;;;;', 'WIFI:S', `WIFI:S:${'x'.repeat(9000)}`, 'wifi:T:WPA;S:a']) assert.doesNotThrow(() => parseWifi(bad));
    assert.equal(parseWifi('wifi:T:WPA;S:a').ssid, 'a');
  });
});

describe('QR codes for sign-in and apps', () => {
  test('device sign-in code page', () => {
    const r = scan(QR.deviceCode);
    assert.equal(r.payload?.kind, 'sign-in-code');
    assert.equal(does(r), 'Opens a Microsoft page where you type a sign-in code');
    // A sign-in code page reached by scanning someone else's QR code is the classic device-code
    // phishing path; engine 0.1.1 rates it high (it was medium before).
    assert.equal(r.display, 'high');
    assert.ok(r.reasons.some((x) => x.id === 'auth.device-code.from-qr'));
    assert.equal(r.links[0]?.open?.friction, 'deliberate');
  });

  test('device sign-in page with the code already filled in is critical', () => {
    const r = scan(QR.deviceCodePrefilled);
    assert.equal(r.display, 'critical');
    assert.equal(r.links[0]?.open?.friction, 'deliberate');
  });

  test('app file download', () => {
    const r = scan(QR.apk);
    assert.equal(r.payload?.kind, 'app-file');
    assert.equal(does(r), 'Downloads an app file (BankingApp_v2.apk) from outside the app store');
    assert.equal(r.display, 'high');
  });

  test('iPhone profile and enterprise app', () => {
    assert.equal(scan(QR.iosProfile).payload?.kind, 'ios-profile');
    const ent = scan(QR.iosEnterprise);
    assert.equal(ent.payload?.kind, 'ios-enterprise-app');
    assert.equal(ent.open, null);
    assert.equal(ent.refused, true);
  });

  test('app store pages, app links and intents', () => {
    assert.equal(scan(QR.market).payload?.kind, 'app-store');
    assert.equal(scan(QR.playStore).payload?.kind, 'app-store');
    assert.equal(scan(QR.playStore).links[0]?.view.domain, 'google.com');
    assert.equal(scan(QR.intent).payload?.kind, 'app-link');
    assert.equal(does(scan(QR.unknownScheme)), 'Opens an app on your phone (someapp)');
    assert.equal(scan(QR.unknownScheme).open, null);
  });

  test('authenticator codes', () => {
    assert.equal(scan(QR.otp).payload?.kind, 'otp-setup');
    assert.ok(fact(scan(QR.otp), 'fact.account')?.value.includes('Example'));
    assert.equal(scan(QR.otpExport).payload?.kind, 'otp-export');
    assert.equal(scan(QR.otpExport).display, 'high');
    assert.equal(scan(QR.authenticator).payload?.kind, 'authenticator');
  });

  test('Telegram proxy', () => {
    const r = scan(QR.telegramProxy);
    assert.equal(r.payload?.kind, 'telegram-proxy');
    assert.equal(fact(r, 'fact.website')?.value, 'proxy.example');
  });
});

describe('everyday QR codes', () => {
  test('plain web link: safe, shows the website, one tap to open, never opened by itself', () => {
    const r = scan(QR.plainUrl);
    assert.equal(r.payload?.kind, 'link');
    assert.equal(does(r), 'Opens a web page on example.com');
    assert.equal(r.display, 'safe');
    assert.deepEqual(r.links[0]?.open, { href: 'https://example.com/menu', target: 'web', friction: 'tap' });
    assert.equal(r.open, null);
  });

  test('look-alike link: high, deliberate step', () => {
    const r = scan(QR.lookalike);
    assert.equal(r.display, 'high');
    assert.equal(r.links[0]?.open?.friction, 'deliberate');
  });

  test('a web address without a scheme opens exactly what was analysed', () => {
    const r = scan(QR.bareDomain);
    assert.equal(r.payload?.kind, 'link');
    assert.equal(r.links[0]?.view.href, 'http://example.org/path');
    assert.equal(r.links[0]?.view.shown, 'example.org/path');
  });

  test('plain text: nothing to open', () => {
    const r = scan(QR.text);
    assert.equal(r.payload?.kind, 'text');
    assert.equal(r.display, 'safe');
    assert.equal(r.open, null);
    assert.equal(r.refused, false);
    assert.equal(r.payload?.content, QR.text);
  });

  test('text with a link inside is checked like a message', () => {
    const r = scan(`Free gift! Visit ${QR.lookalike} today`);
    assert.equal(r.kind, 'qr');
    assert.equal(r.payload?.kind, 'text');
    assert.equal(r.display, 'high');
    assert.equal(r.links[0]?.view.domain, 'paypa1.example');
  });

  test('phone, text message, email, contact, place', () => {
    const tel = scan(QR.tel);
    assert.equal(does(tel), 'Calls +15555550123');
    assert.equal(tel.open?.target, 'app');
    assert.equal(tel.open?.friction, 'confirm', 'handing over to another app always asks first');
    const sms = scan(QR.sms);
    assert.equal(sms.payload?.kind, 'sms');
    assert.equal(fact(sms, 'fact.messageText')?.value, 'JOIN');
    const mail = scan(QR.mailto);
    assert.equal(does(mail), 'Writes an email to hello@example.org');
    assert.equal(fact(mail, 'fact.note')?.value, 'Hi');
    const card = scan(QR.vcard);
    assert.equal(card.payload?.kind, 'contact');
    assert.equal(fact(card, 'fact.number')?.value, '+15555550123');
    const geo = scan(QR.geo);
    assert.equal(geo.payload?.kind, 'location');
    assert.equal(fact(geo, 'fact.place')?.value, '48.8584, 2.2945');
  });

  test('empty code', () => {
    const r = scan(QR.empty);
    assert.equal(r.payload?.kind, 'empty');
    assert.notEqual(r.display, 'safe');
  });
});

describe('dangerous and hostile QR codes', () => {
  test('codes that run code or open a system tool are critical and can never be opened', () => {
    for (const payload of [QR.script, QR.dataPage, QR.script.toUpperCase()]) {
      const r = scan(payload);
      assert.equal(r.payload?.kind, 'danger', payload);
      assert.equal(r.display, 'critical');
      assert.equal(r.open, null);
      assert.equal(r.refused, true);
      assert.ok(r.reasons.some((x) => x.id.startsWith('url.scheme.')));
    }
  });

  test('every value shown is sanitised', () => {
    const r = scan('upi://pay?pa=x@examplebank&pn=Evil%E2%80%AEknaB&am=5');
    const all = JSON.stringify([r.payload, r.reasons]);
    assert.ok(!all.includes('‮'));
    const wifi = scan(`WIFI:T:WPA;S:Net‮work;P:pa​ss;;`);
    assert.ok(!JSON.stringify(wifi.payload).includes('‮'));
    assert.ok(fact(wifi, 'fact.password')?.value.includes('<U+200B>'));
  });

  test('the raw content is capped', () => {
    const r = scan(`https://example.com/${'a'.repeat(5000)}`);
    assert.ok((r.payload?.content.length ?? 9999) <= 601);
  });

  test('never throws on hostile payloads', () => {
    const payloads = ['\u0000', 'WIFI:' + ';'.repeat(5000), 'upi://pay?' + '&'.repeat(5000), 'otpauth://totp/%zz?secret=%', '000201' + '9'.repeat(3000), 'http://[', 'tg://', 'BEGIN:VCARD', 'x'.repeat(200_000), 'sms:', 'geo:', 'mailto:?', 'ethereum:', 'solana:%'];
    for (const p of payloads) assert.doesNotThrow(() => scan(p), p.slice(0, 20));
  });

  test('a very long payload is cut and never reported as safe', () => {
    const r = scan('x'.repeat(200_000));
    assert.equal(r.input.length, 100_000);
    assert.notEqual(r.display, 'safe');
  });
});

describe('web address inside a payload', () => {
  test('accepts web links, with or without a scheme', () => {
    assert.equal(payloadWebUrl('https://example.com/a'), 'https://example.com/a');
    assert.equal(payloadWebUrl('example.org/path'), 'http://example.org/path');
    assert.equal(payloadWebUrl('example.org:8080/path'), 'http://example.org:8080/path');
    assert.equal(payloadWebUrl('http://localhost/x'), 'http://localhost/x');
    assert.equal(payloadWebUrl('  https://exa​mple.com/  '), 'https://example.com/');
  });

  test('rejects everything else', () => {
    for (const p of [QR.signal, QR.whatsapp, QR.script, QR.wifi, QR.text, 'hello', '', 'two words.com']) assert.equal(payloadWebUrl(p), undefined, p);
  });
});

describe('translations of QR results', () => {
  test('the sentence and the facts use the chosen language catalog', () => {
    const upper = (key: Parameters<typeof t>[0], params?: Parameters<typeof t>[1]): string => t(key, params).toUpperCase();
    const r = checkQr(QR.signal, { locale: 'en', t: upper, source: 'camera' });
    assert.equal(stripIsolates(r.payload?.does ?? ''), 'LINKS A NEW DEVICE TO YOUR SIGNAL ACCOUNT');
    assert.equal(r.payload?.facts[0]?.label, 'APP');
  });

  test('engine findings follow the locale', () => {
    const ur = checkQr(QR.signal, { ...EN, locale: 'ur' });
    assert.notEqual(ur.reasons[0]?.title, scan(QR.signal).reasons[0]?.title);
    assert.equal(ur.display, 'critical');
  });
});
