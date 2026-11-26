// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkQr, checkText, type CheckResult } from '../src/lib/check.ts';
import { addEntry, entryFor, HISTORY_LABEL_MAX, HISTORY_MAX, type HistoryEntry, parseHistory, serializeHistory } from '../src/lib/history.ts';
import { APP_SCHEMES, DELIBERATE_WAIT_SECONDS, frictionFor, openActionFor, openTarget, severityRank, WEB_SCHEMES } from '../src/lib/open-policy.ts';
import { buildShareText, SHARE_MAX_ITEMS } from '../src/lib/share-result.ts';
import { EN, LINKS, MESSAGES, QR, t } from './helpers/samples.ts';

describe('what may be opened', () => {
  test('web links may be opened in the browser', () => {
    assert.deepEqual(openTarget('https://example.com/a?b#c'), { href: 'https://example.com/a?b#c', target: 'web' });
    assert.deepEqual(openTarget('HTTP://EXAMPLE.com'), { href: 'http://example.com/', target: 'web' });
  });

  test('a short list of app links may be handed to another app', () => {
    for (const link of ['tel:+15555550123', 'sms:+15555550123', 'mailto:a@example.org', 'geo:1,2', QR.upi]) assert.equal(openTarget(link)?.target, 'app', link);
    assert.deepEqual([...APP_SCHEMES].sort(), ['geo', 'mailto', 'sms', 'tel', 'upi']);
    assert.deepEqual([...WEB_SCHEMES], ['http', 'https']);
  });

  test('links that run code, read files or start arbitrary apps can never be opened', () => {
    const never = [
      QR.script,
      QR.script.toUpperCase(),
      `  ${QR.script}`,
      `\t${QR.script}`,
      QR.script.replace('script', 'scr\nipt'),
      QR.dataPage,
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://example.com/x',
      'about:blank',
      'intent://scan/#Intent;package=x;end',
      'itms-services://?action=download-manifest',
      'search-ms:query=x',
      'ms-msdt:/id',
      'chrome://settings',
      'view-source:https://example.com',
      QR.signal,
      QR.telegram,
      QR.walletConnect,
      QR.otp,
      'ftp://example.com/x',
      'ws://example.com/',
    ];
    for (const link of never) assert.equal(openTarget(link), null, link.slice(0, 30));
  });

  test('things that are not links cannot be opened', () => {
    for (const x of ['', 'hello', 'example.com', 'https://', 'http://', null, undefined, 'x'.repeat(9000)]) assert.equal(openTarget(x as string), null);
  });

  test('the address opened is the normalised one, never the raw text', () => {
    assert.equal(openTarget('https://example.com/a b')?.href, 'https://example.com/a%20b');
    assert.equal(openTarget(' https://example.com/x ')?.href, 'https://example.com/x');
  });

  test('friction grows with the risk', () => {
    assert.equal(frictionFor('safe'), 'tap');
    assert.equal(frictionFor('low'), 'tap');
    assert.equal(frictionFor('medium'), 'confirm');
    assert.equal(frictionFor('unknown'), 'confirm');
    assert.equal(frictionFor('high'), 'deliberate');
    assert.equal(frictionFor('critical'), 'deliberate');
    assert.ok(DELIBERATE_WAIT_SECONDS >= 3);
  });

  test('handing over to another app always asks first', () => {
    assert.equal(openActionFor('tel:+15555550123', 'safe')?.friction, 'confirm');
    assert.equal(openActionFor('tel:+15555550123', 'high')?.friction, 'deliberate');
    assert.equal(openActionFor('https://example.com/', 'safe')?.friction, 'tap');
  });

  test('verdicts can be compared: "could not check" is never treated as fine', () => {
    const order = (['safe', 'low', 'unknown', 'medium', 'high', 'critical'] as const).map(severityRank);
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
    assert.ok(severityRank('unknown') > severityRank('low') && severityRank('unknown') < severityRank('medium'));
  });

  test('"never" wins over everything', () => {
    assert.equal(openActionFor('https://example.com/', 'safe', true), null);
  });
});

describe('optional history', () => {
  const entry = (i: number): HistoryEntry => ({ at: 1_800_000_000_000 + i, kind: 'link', level: 'safe', label: `site${i}.example` });

  test('newest first, capped', () => {
    let list: HistoryEntry[] = [];
    for (let i = 0; i < HISTORY_MAX + 25; i++) list = addEntry(list, entry(i));
    assert.equal(list.length, HISTORY_MAX);
    assert.equal(list[0]?.label, `site${HISTORY_MAX + 24}.example`);
    assert.equal(list[HISTORY_MAX - 1]?.label, 'site25.example');
  });

  test('adding does not change the old list', () => {
    const a = [entry(1)];
    const b = addEntry(a, entry(2));
    assert.equal(a.length, 1);
    assert.equal(b.length, 2);
    assert.deepEqual(addEntry(a, entry(3), 0), []);
  });

  test('stores only the time, kind, level and website name of a message check', () => {
    const result = checkText(MESSAGES.parcel, EN) as CheckResult;
    const e = entryFor(result, 123);
    assert.deepEqual(e, { at: 123, kind: 'message', level: result.display, label: 'post-delivery-fee.example' });
    const stored = serializeHistory([e]);
    assert.ok(!stored.includes('parcel') && !stored.includes('customs') && !stored.includes('/pay'), 'no message text and no full link');
  });

  test('a message without links stores no text at all', () => {
    const e = entryFor(checkText(MESSAGES.family, EN) as CheckResult, 5);
    assert.deepEqual(e, { at: 5, kind: 'message', level: 'high', label: '' });
  });

  test('a QR check stores nothing of what the code contains', () => {
    assert.deepEqual(entryFor(checkQr(QR.wifi, EN), 7), { at: 7, kind: 'qr', level: 'low', label: '' });
    assert.deepEqual(entryFor(checkQr(QR.signal, EN), 8), { at: 8, kind: 'qr', level: 'critical', label: '' });
    assert.deepEqual(entryFor(checkQr(QR.plainUrl, EN), 9), { at: 9, kind: 'qr', level: 'safe', label: 'example.com' });
    assert.deepEqual(Object.keys(entryFor(checkQr(QR.upi, EN), 1)).sort(), ['at', 'kind', 'label', 'level']);
  });

  test('labels are capped', () => {
    const result = checkText(`https://${'a'.repeat(60)}.${'b'.repeat(60)}.example/x`, EN) as CheckResult;
    assert.ok(entryFor(result, 1).label.length <= HISTORY_LABEL_MAX + 1);
  });

  test('round trip through storage', () => {
    const list = [entry(2), { ...entry(1), kind: 'qr', level: 'critical' } as HistoryEntry];
    assert.deepEqual(parseHistory(serializeHistory(list)), list);
  });

  test('storage is untrusted: junk is dropped, never thrown', () => {
    for (const junk of [null, undefined, '', 'not json', '{}', '42', '"x"', '[1,2,3]', '[null]', `[${'x'.repeat(10)}`]) assert.deepEqual(parseHistory(junk), []);
    const mixed = JSON.stringify([entry(1), { at: 'x', kind: 'link', level: 'safe', label: '' }, { at: 1, kind: 'evil', level: 'safe', label: '' }, { at: 1, kind: 'link', level: 'bogus', label: '' }, { at: 2, kind: 'qr', level: 'high', label: 5 }, entry(2)]);
    assert.deepEqual(parseHistory(mixed).map((e) => e.at), [entry(1).at, entry(2).at]);
  });

  test('stored labels are sanitised again when read and the list is capped', () => {
    const evil = JSON.stringify([{ at: 1, kind: 'link', level: 'safe', label: `a‮b${'x'.repeat(500)}` }]);
    const label = parseHistory(evil)[0]?.label ?? '';
    assert.ok(label.includes('<U+202E>') && label.length < 100);
    const many = JSON.stringify(Array.from({ length: 300 }, (_v, i) => entry(i)));
    assert.equal(parseHistory(many).length, HISTORY_MAX);
    assert.deepEqual(parseHistory('x'.repeat(300_000)), []);
  });
});

describe('"Share this result" text', () => {
  test('has the verdict, the reasons and the advice', () => {
    const r = checkText(MESSAGES.parcel, EN) as CheckResult;
    const text = buildShareText(r, t);
    assert.ok(text.startsWith(t('result.shareIntro')));
    assert.ok(text.includes(`Message: ${t(`level.${r.display}`).toUpperCase()}`));
    assert.ok(text.includes(`- ${r.reasons[0]?.title}`));
    assert.ok(text.includes(`- ${r.advice[0]}`));
    assert.ok(text.endsWith(t('result.shareOutro')));
  });

  test('never contains the message, and website names are made untappable', () => {
    const r = checkText(MESSAGES.parcel, EN) as CheckResult;
    const text = buildShareText(r, t);
    assert.ok(text.includes('post-delivery-fee[.]example'));
    assert.ok(!text.includes('post-delivery-fee.example'));
    assert.ok(!text.includes('customs fee') && !text.includes('http://') && !text.includes('/pay'));
  });

  test('never contains a QR payload or its secrets', () => {
    for (const payload of [QR.wifi, QR.signal, QR.otp, QR.walletConnect]) {
      const text = buildShareText(checkQr(payload, EN), t);
      assert.ok(!text.includes('coffee1234') && !text.includes('pub_key') && !text.includes('JBSWY3DP') && !text.includes('symKey'), payload.slice(0, 12));
      assert.ok(text.includes('QR code:'));
    }
    assert.ok(buildShareText(checkQr(QR.signal, EN), t).includes('Links a new device to your Signal account'));
  });

  test('names inside sentences cannot become links either', () => {
    const text = buildShareText(checkQr('WIFI:T:WPA;S:evil.example/login;P:x;;', EN), t);
    assert.ok(text.includes('evil[.]example/login'));
    assert.ok(!/evil\.example/.test(text));
  });

  test('a clean result has no "why" section and no isolate characters', () => {
    const text = buildShareText(checkText(LINKS.plain, EN) as CheckResult, t);
    assert.ok(!text.includes(t('result.why')));
    assert.ok(text.includes('example[.]com'));
    assert.ok(!/[⁨⁩]/.test(buildShareText(checkQr(QR.upi, EN), t)));
  });

  test('is short even for a long list of findings', () => {
    const many = `${MESSAGES.bank} ${Array.from({ length: 9 }, (_v, i) => `https://paypa1.example/p${i}`).join(' ')}`;
    const text = buildShareText(checkText(many, EN) as CheckResult, t);
    assert.ok(text.split('\n').filter((l) => l.startsWith('- ')).length <= SHARE_MAX_ITEMS * 2);
    assert.ok(text.length < 1500);
  });
});
