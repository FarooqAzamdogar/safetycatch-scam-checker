// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { APP_LINK_SCHEMES, dedupeLinks, describeLink, findAppLinks, findLinks, type FoundLink, isSingleLink, linkKey, MAX_LINKS, schemeOf } from '../src/lib/links.ts';
import { defang, defangText, hasInvisible, isolate, safeSlice, stripInvisible, stripIsolates, visible } from '../src/lib/text.ts';
import { LINKS, QR } from './helpers/samples.ts';

describe('showing untrusted text', () => {
  test('spells out invisible and direction-changing characters', () => {
    assert.equal(visible('pay​pal'), 'pay<U+200B>pal');
    assert.equal(visible('abc‮gnp.exe'), 'abc<U+202E>gnp.exe');
    assert.equal(visible('a\u0000b\u0007c'), 'a<U+0000>b<U+0007>c');
    assert.equal(hasInvisible('pay​pal'), true);
    assert.equal(hasInvisible('paypal'), false);
  });

  test('keeps ordinary text, emoji and other scripts as they are', () => {
    for (const s of ['Hello, world!', 'مرحبا بالعالم', 'नमस्ते', 'héllo ñ ü', 'ok 👍🏽']) assert.equal(visible(s), s);
  });

  test('caps long text and never splits a surrogate pair', () => {
    const out = visible('a'.repeat(1000), { max: 50 });
    assert.equal(out.length, 51);
    assert.ok(out.endsWith('…'));
    assert.equal(safeSlice('ab😀', 3), 'ab');
    assert.equal(visible('\ud83d', { max: 10 }), '�');
  });

  test('can flatten line breaks for one-line display', () => {
    assert.equal(visible('a\r\nb\tc', { oneLine: true }), 'a b c');
    assert.equal(visible('a\r\nb'), 'a\nb');
  });

  test('accepts non-strings without throwing', () => {
    assert.equal(visible(undefined), '');
    assert.equal(visible(null), '');
    assert.equal(visible(42), '42');
  });

  test('isolates wrap a value and can be removed again', () => {
    assert.equal(isolate('x'), '⁨x⁩');
    assert.equal(stripIsolates(isolate('x')), 'x');
    assert.equal(stripInvisible('a​‮b'), 'ab');
  });

  test('defangs links so chat apps do not make them tappable', () => {
    assert.equal(defang('https://bad.example/x.html'), 'hxxps://bad[.]example/x.html');
    assert.equal(defang('http://a.b.example'), 'hxxp://a[.]b[.]example');
    assert.equal(defang('bad.example'), 'bad[.]example');
    assert.equal(defang('tg:'), 'tg[:]');
    assert.equal(defangText('Joins Wi-Fi network "evil.example/x". Done.'), 'Joins Wi-Fi network "evil[.]example/x". Done.');
    assert.equal(defangText('see https://a.example now'), 'see https[:]//a[.]example now');
  });
});

describe('finding links in text', () => {
  test('finds links with a scheme, www links and bare domains', () => {
    const { links, more } = findLinks('see example.com/a and https://example.org/b, also www.example.net.');
    assert.deepEqual(links.map((l) => l.url), ['https://example.com/a', 'https://example.org/b', 'https://www.example.net']);
    assert.deepEqual(links.map((l) => l.hadScheme), [false, true, false]);
    assert.equal(more, false);
  });

  test('keeps the raw spelling for display', () => {
    const { links } = findLinks('Go to EXAMPLE.com/Path now');
    assert.equal(links[0]?.raw, 'EXAMPLE.com/Path');
  });

  test('does not treat email addresses or file names as links', () => {
    assert.deepEqual(findLinks('mail me at someone@example.org or open notes.txt').links, []);
  });

  test('ordinary text has no links', () => {
    assert.deepEqual(findLinks('Are we still on for lunch at 1pm?').links, []);
    assert.deepEqual(findLinks('').links, []);
  });

  test('removes repeats that differ only in case or a trailing slash', () => {
    const { links } = findLinks('HTTPS://Example.COM https://example.com/ https://example.com');
    assert.equal(links.length, 1);
  });

  test('keeps links that really differ (query, scheme, host)', () => {
    const { links } = findLinks('https://example.com/a https://example.com/a?x=1 http://example.com/a https://example.org/a');
    assert.equal(links.length, 4);
  });

  test('known engine behaviour: links that differ only in letter case are merged by the extractor', () => {
    // extractUrls() compares whole links in lower case. Paths are case-sensitive on
    // the web, so this is listed as an engine issue in docs/ARCHITECTURE.md; the host
    // is the same either way, so the website is still checked.
    assert.equal(findLinks('https://example.com/a https://example.com/A').links.length, 1);
  });

  test('drops a link written without a scheme when the same link has one', () => {
    const { links } = findLinks('example.com/pay or https://example.com/pay');
    assert.deepEqual(links.map((l) => l.url), ['https://example.com/pay']);
    assert.equal(links[0]?.hadScheme, true);
  });

  test('reports when there are more links than the limit', () => {
    const many = Array.from({ length: MAX_LINKS + 3 }, (_v, i) => `https://example.com/p${i}`).join(' ');
    const { links, more } = findLinks(many);
    assert.equal(links.length, MAX_LINKS);
    assert.equal(more, true);
    assert.equal(findLinks(many, 20).more, false);
  });

  test('linkKey normalises scheme, host and default port only', () => {
    assert.equal(linkKey('HTTP://Example.com:80/A?b#c'), 'http://example.com/A?b#c');
    assert.equal(linkKey('not a link'), 'not a link');
  });

  test('dedupeLinks is stable and keeps the first spelling', () => {
    const links: FoundLink[] = [
      { url: 'https://example.com/', raw: 'https://example.com/', index: 0, hadScheme: true },
      { url: 'https://EXAMPLE.com', raw: 'https://EXAMPLE.com', index: 30, hadScheme: true },
    ];
    assert.deepEqual(dedupeLinks(links).map((l) => l.index), [0]);
  });
});

describe('app links inside messages', () => {
  test('finds device-linking and wallet links', () => {
    const text = `Tap to verify: ${QR.telegram} or scan ${QR.signal}. Wallet: ${QR.walletConnect}`;
    assert.deepEqual(findAppLinks(text), [QR.telegram, QR.signal, QR.walletConnect]);
  });

  test('ignores ordinary words that end in a colon', () => {
    assert.deepEqual(findAppLinks('wc: closed today. tg: hello. bitcoin: up 3%. Note: upi is popular.'), []);
  });

  test('does not match inside a longer word and respects the limit', () => {
    assert.deepEqual(findAppLinks('mytg://login?token=abcdef'), []);
    const many = Array.from({ length: 6 }, (_v, i) => `tg://login?token=token${i}`).join(' ');
    assert.equal(findAppLinks(many).length, 3);
  });

  test('every listed scheme is lower case', () => {
    for (const s of APP_LINK_SCHEMES) assert.equal(s, s.toLowerCase());
  });
});

describe('schemes and single links', () => {
  test('schemeOf reads the scheme the way a browser does', () => {
    assert.equal(schemeOf('https://example.com'), 'https');
    assert.equal(schemeOf('  JaVaScRiPt:alert(1)'), 'javascript');
    assert.equal(schemeOf('java\tscript:alert(1)'), 'javascript');
    assert.equal(schemeOf('\u0001data:text/html,x'), 'data');
    assert.equal(schemeOf('example.com/path'), '');
    assert.equal(schemeOf('example.com:8080/path'), '');
    assert.equal(schemeOf('com.example.app://open'), 'com.example.app');
    assert.equal(schemeOf('Table 12: thank you'), '');
  });

  test('isSingleLink recognises one link and nothing else', () => {
    for (const s of ['https://example.com/a?b=1', 'example.com/a', 'www.example.com', QR.telegram, QR.upi, QR.script, 'mailto:a@example.org']) {
      assert.equal(isSingleLink(s), true, s);
    }
    for (const s of ['hello', 'see https://example.com', 'Note: call me', 'https://example.com and more', '', '12:30', 'ok.']) {
      assert.equal(isSingleLink(s), false, s);
    }
  });
});

describe('showing a link safely', () => {
  test('puts the registrable domain first', () => {
    const v = describeLink('https://login.secure.example.co.uk:8443/path?x=1#y');
    assert.equal(v.domain, 'example.co.uk');
    assert.equal(v.host, 'login.secure.example.co.uk');
    assert.deepEqual(v.parts, { before: 'https://login.secure.', domain: 'example.co.uk', after: ':8443/path?x=1#y' });
    assert.equal(v.href, 'https://login.secure.example.co.uk:8443/path?x=1#y');
  });

  test('shows the decoded form of an international name next to the real one', () => {
    const v = describeLink(LINKS.homograph);
    assert.equal(v.domain, 'xn--pple-43d.example');
    assert.equal(v.domainUnicode, 'аpple.example'); // first letter is Cyrillic
    assert.notEqual(v.domainUnicode, 'apple.example');
    assert.equal(describeLink(LINKS.plain).domainUnicode, null);
  });

  test('exposes the "name@host" trick: the real website is after the @', () => {
    const v = describeLink(LINKS.userInfo);
    assert.equal(v.hasUserInfo, true);
    assert.equal(v.domain, 'example.net');
    assert.equal(v.parts.before, 'https://example.com@login.');
  });

  test('handles numeric addresses and single-word hosts', () => {
    const ip = describeLink('http://192.168.1.10/admin');
    assert.equal(ip.isIp, true);
    assert.equal(ip.domain, '192.168.1.10');
    assert.equal(describeLink('http://localhost:3000/').domain, 'localhost');
    assert.equal(describeLink('http://[::1]/').isIp, true);
  });

  test('an unreadable link has no address to open', () => {
    const v = describeLink('http://');
    assert.equal(v.href, null);
    assert.equal(v.domain, '');
  });

  test('app links are shown whole and have no website part', () => {
    const v = describeLink(QR.telegram);
    assert.equal(v.scheme, 'tg');
    assert.equal(v.domain, '');
    assert.equal(v.host, '');
    assert.equal(v.parts.after, QR.telegram);
  });

  test('long and hostile links are capped and sanitised', () => {
    const v = describeLink(`https://example.com/${'a'.repeat(5000)}`);
    assert.ok(v.shown.length <= 501);
    assert.ok(v.parts.after.length <= 441);
    const hidden = describeLink('https://exa​mple.com/p‮ath', 'https://exa​mple.com/p‮ath');
    assert.ok(hidden.shown.includes('<U+200B>'));
    assert.equal(hidden.domain, 'example.com', 'the address opened is the one the engine read (invisible characters removed)');
    assert.ok(!/[​‮]/.test(JSON.stringify(hidden)));
  });

  test('the shown link is what the person wrote, the address is the absolute form', () => {
    const v = describeLink('https://example.com/a', 'EXAMPLE.com/a');
    assert.equal(v.shown, 'EXAMPLE.com/a');
    assert.equal(v.href, 'https://example.com/a');
  });
});
