// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Finding, RiskLevel, Verdict } from 'safetycatch-engine';
import { checkText, combineVerdicts, displayLevel, MAX_ADVICE, MAX_INPUT_CHARS, type Part, type Reason, worseLevel } from '../src/lib/check.ts';
import { MAX_LINKS } from '../src/lib/links.ts';
import { EN, LINKS, MESSAGES, QR, t } from './helpers/samples.ts';

function finding(ruleId: string, severity: RiskLevel, evidence?: string): Finding {
  return { ruleId, severity, title: `title of ${ruleId}`, detail: `detail of ${ruleId}`, ...(evidence ? { evidence } : {}) };
}

function verdict(level: RiskLevel, findings: Finding[] = [], advice: string[] = [], extra: Partial<Verdict> = {}): Verdict {
  return { analyzer: 'message', level, score: 0, findings, advice, ...extra };
}

describe('combining verdicts into one', () => {
  test('nothing found: safe, no reasons, no advice', () => {
    const c = combineVerdicts([{ verdict: verdict('safe', [], ['No warning signs found.']), origin: 'message' }]);
    assert.equal(c.level, 'safe');
    assert.equal(c.display, 'safe');
    assert.deepEqual(c.reasons, []);
    assert.deepEqual(c.advice, []);
  });

  test('the level is the most severe level of any part', () => {
    const parts: Part[] = [
      { verdict: verdict('low', [finding('a', 'low')]), origin: 'message' },
      { verdict: verdict('critical', [finding('b', 'critical')]), origin: 'link', about: 'x.example' },
      { verdict: verdict('medium', [finding('c', 'medium')]), origin: 'link', about: 'y.example' },
    ];
    assert.equal(combineVerdicts(parts).level, 'critical');
  });

  test('reasons are sorted, most severe first, and keep their order otherwise', () => {
    const parts: Part[] = [
      { verdict: verdict('medium', [finding('m1', 'medium'), finding('l1', 'low')]), origin: 'message' },
      { verdict: verdict('high', [finding('h1', 'high'), finding('m2', 'medium')]), origin: 'link', about: 'x.example' },
    ];
    assert.deepEqual(combineVerdicts(parts).reasons.map((r) => r.id), ['h1', 'm1', 'm2', 'l1']);
  });

  test('a link finding repeated by the message analyzer is shown once, with the website', () => {
    const parts: Part[] = [
      { verdict: verdict('high', [finding('url.lookalike-domain', 'high', 'bad.example'), finding('msg.urgency', 'low', 'now')]), origin: 'message' },
      { verdict: verdict('high', [finding('url.lookalike-domain', 'high', 'bad.example')]), origin: 'link', about: 'bad.example' },
      { verdict: verdict('high', [finding('url.lookalike-domain', 'high', 'bad.example')]), origin: 'link', about: 'bad.example' },
    ];
    const reasons = combineVerdicts(parts).reasons;
    assert.deepEqual(reasons.map((r) => [r.id, r.origin, r.about]), [['url.lookalike-domain', 'link', 'bad.example'], ['msg.urgency', 'message', undefined]]);
  });

  test('the same rule for two different websites is kept twice', () => {
    const parts: Part[] = [
      { verdict: verdict('high', [finding('url.lookalike-domain', 'high', 'a.example')]), origin: 'link', about: 'a.example' },
      { verdict: verdict('high', [finding('url.lookalike-domain', 'high', 'b.example')]), origin: 'link', about: 'b.example' },
    ];
    assert.equal(combineVerdicts(parts).reasons.length, 2);
  });

  test('advice comes from the parts that warned, most severe first, without repeats', () => {
    const parts: Part[] = [
      { verdict: verdict('safe', [], ['No warning signs found.']), origin: 'message' },
      { verdict: verdict('medium', [finding('m', 'medium')], ['Be careful.', 'Shared line.']), origin: 'link' },
      { verdict: verdict('high', [finding('h', 'high')], ['Do not open.', 'Shared line.']), origin: 'link' },
    ];
    assert.deepEqual(combineVerdicts(parts).advice, ['Do not open.', 'Shared line.', 'Be careful.']);
  });

  test('advice is capped', () => {
    const lines = Array.from({ length: 9 }, (_v, i) => `line ${i}`);
    const c = combineVerdicts([{ verdict: verdict('high', [finding('h', 'high')], lines), origin: 'message' }]);
    assert.equal(c.advice.length, MAX_ADVICE);
  });

  test('a warning without advice gets the fallback advice', () => {
    const c = combineVerdicts([{ verdict: verdict('low', [finding('l', 'low')], []), origin: 'qr' }], [], 'Ask the sender.');
    assert.deepEqual(c.advice, ['Ask the sender.']);
  });

  test('fail safe: a failed part is never shown as safe or low', () => {
    const failed = verdict('low', [finding('engine.error', 'low')], ['We could not finish checking this.'], { meta: { incomplete: true } });
    const c = combineVerdicts([{ verdict: verdict('safe'), origin: 'message' }, { verdict: failed, origin: 'link', about: 'x.example' }]);
    assert.equal(c.incomplete, true);
    assert.equal(c.display, 'unknown');
    assert.deepEqual(c.advice, ['We could not finish checking this.']);
  });

  test('a failed part does not hide a serious finding from another part', () => {
    const failed = verdict('low', [finding('engine.error', 'low')], [], { meta: { incomplete: true } });
    const c = combineVerdicts([{ verdict: failed, origin: 'message' }, { verdict: verdict('high', [finding('h', 'high')], ['Stop.']), origin: 'link' }]);
    assert.equal(c.display, 'high');
    assert.equal(c.incomplete, true);
  });

  test('reasons added by the app raise the level', () => {
    const extra: Reason[] = [{ id: 'app.x', severity: 'high', title: 'T', detail: 'D', origin: 'app' }];
    const c = combineVerdicts([{ verdict: verdict('medium', [finding('m', 'medium')], ['Careful.']), origin: 'link' }], extra);
    assert.equal(c.level, 'high');
    assert.equal(c.reasons[0]?.id, 'app.x');
  });

  test('truncation and missing translations are reported', () => {
    const c = combineVerdicts([{ verdict: verdict('safe', [], [], { truncated: true, meta: { untranslated: 3 } }), origin: 'message' }]);
    assert.equal(c.truncated, true);
    assert.equal(c.untranslated, true);
  });

  test('over-long engine strings are capped', () => {
    const long: Finding = { ruleId: 'x', severity: 'low', title: 'T'.repeat(5000), detail: 'D'.repeat(5000), evidence: 'E'.repeat(5000) };
    const r = combineVerdicts([{ verdict: verdict('low', [long]), origin: 'message' }]).reasons[0];
    assert.ok((r?.title.length ?? 0) <= 300 && (r?.detail.length ?? 0) <= 900 && (r?.evidence?.length ?? 0) <= 200);
  });

  test('display level helpers', () => {
    assert.equal(displayLevel('safe', true), 'unknown');
    assert.equal(displayLevel('low', true), 'unknown');
    assert.equal(displayLevel('medium', true), 'medium');
    assert.equal(displayLevel('safe', false), 'safe');
    assert.equal(worseLevel('low', 'high'), 'high');
    assert.equal(worseLevel('unknown', 'low'), 'unknown');
    assert.equal(worseLevel('unknown', 'medium'), 'medium');
    assert.equal(worseLevel('critical', 'unknown'), 'critical');
  });
});

describe('checking a message', () => {
  test('nothing to check', () => {
    assert.equal(checkText('', EN), null);
    assert.equal(checkText('   \n\t ', EN), null);
    assert.equal(checkText(undefined as unknown as string, EN), null);
  });

  test('an ordinary message is safe and has nothing to do', () => {
    const r = checkText(MESSAGES.lunch, EN);
    assert.equal(r?.kind, 'message');
    assert.equal(r?.display, 'safe');
    assert.deepEqual(r?.reasons, []);
    assert.deepEqual(r?.advice, []);
    assert.deepEqual(r?.links, []);
  });

  test('an ordinary message with an ordinary link is safe and the link can be opened with one tap', () => {
    const r = checkText(MESSAGES.recipe, EN);
    assert.equal(r?.display, 'safe');
    assert.equal(r?.links.length, 1);
    assert.equal(r?.links[0]?.view.domain, 'example.com');
    assert.deepEqual(r?.links[0]?.open, { href: 'https://example.com/recipes/lentil-soup', target: 'web', friction: 'tap' });
  });

  test('a delivery-fee text with a link is high risk', () => {
    const r = checkText(MESSAGES.parcel, EN);
    assert.equal(r?.kind, 'message');
    assert.ok(r?.display === 'high' || r?.display === 'critical');
    assert.ok((r?.reasons.length ?? 0) >= 2);
    assert.ok((r?.advice.length ?? 0) >= 1);
    assert.equal(r?.links[0]?.view.domain, 'post-delivery-fee.example');
    assert.ok(r?.preview.startsWith('Your parcel'));
  });

  test('a link inside a high-risk message needs the deliberate step, even if the link alone looks harmless', () => {
    const r = checkText(MESSAGES.parcel, EN);
    assert.equal(r?.links[0]?.open?.friction, 'deliberate');
  });

  test('account scare, code request and family scams are high risk', () => {
    for (const text of [MESSAGES.bank, MESSAGES.code, MESSAGES.family]) {
      const r = checkText(text, EN);
      assert.ok(r?.display === 'high' || r?.display === 'critical', text.slice(0, 30));
    }
  });

  test('a device sign-in code link inside a message is at least high risk', () => {
    const r = checkText(MESSAGES.deviceCode, EN);
    // The engine (0.1.1 and later) rates a sign-in code link sent in a message itself; the app adds no rule of its own.
    assert.equal(r?.display, 'critical');
    assert.ok(r?.reasons.some((x) => x.id === 'auth.device-code.from-message'));
    assert.ok(r?.reasons.some((x) => x.id === 'auth.device-code'));
    assert.ok(!r?.reasons.some((x) => x.id.startsWith('app.')), 'no app-made reason');
    assert.equal(r?.reasons.filter((x) => x.id === 'auth.device-code.from-message').length, 1, 'the sign-in finding is not repeated');
    assert.ok(['high', 'critical'].includes(r?.links[0]?.level ?? ''), 'the link itself is shown as at least high');
    assert.ok(!r?.reasons.some((x) => x.id.endsWith('.from-qr')), 'a pasted message must not be described as a QR code');
    assert.equal(r?.links[0]?.does, t('qr.does.signInCode', { provider: 'Microsoft' }));
    assert.equal(r?.links[0]?.open?.friction, 'deliberate');
  });

  test('the same sign-in code page pasted alone stays at the engine level (medium)', () => {
    const r = checkText(LINKS.deviceCode, EN);
    assert.equal(r?.kind, 'link');
    assert.equal(r?.display, 'medium');
    assert.ok(!r?.reasons.some((x) => x.id === 'auth.device-code.from-message'));
    assert.ok(!r?.reasons.some((x) => x.id.endsWith('.from-qr')), 'a pasted link must not be described as a QR code');
    assert.equal(r?.links[0]?.open?.friction, 'confirm');
  });

  test('a "link a device" link inside a message is found and is critical', () => {
    const r = checkText(`Tap to verify your account: ${QR.telegram}`, EN);
    assert.equal(r?.display, 'critical');
    assert.equal(r?.links.length, 1);
    assert.equal(r?.links[0]?.does, t('qr.does.deviceLink', { app: 'Telegram' }));
    assert.equal(r?.links[0]?.open, null);
    assert.equal(r?.links[0]?.refused, true);
  });

  test('a device-linking web link (trusted website, dangerous action) is critical', () => {
    const r = checkText(`Confirm your login here ${QR.discord}`, EN);
    assert.equal(r?.display, 'critical');
    assert.equal(r?.links[0]?.view.domain, 'discord.com');
    assert.equal(r?.links[0]?.open, null, 'never opened from here, whatever the website');
    assert.ok(r?.links[0]?.hint?.includes('Discord'));
  });

  test('every link of a message is listed once', () => {
    const r = checkText('One https://example.com/a two https://example.org/b again https://example.com/a', EN);
    assert.deepEqual(r?.links.map((l) => l.view.domain), ['example.com', 'example.org']);
  });

  test('each link carries its own level', () => {
    const r = checkText(`Good https://example.com/a bad ${LINKS.lookalike}`, EN);
    assert.equal(r?.links[0]?.level, 'safe');
    assert.equal(r?.links[1]?.level, 'high');
    assert.equal(r?.display, 'high');
  });

  test('too many links: the rest is not checked, so the result is never "safe"', () => {
    const text = Array.from({ length: MAX_LINKS + 2 }, (_v, i) => `https://example.com/page${i}`).join('\n');
    const r = checkText(`Links:\n${text}`, EN);
    assert.equal(r?.links.length, MAX_LINKS);
    assert.equal(r?.display, 'low');
    assert.ok(r?.reasons.some((x) => x.id === 'app.partial-check'));
    assert.ok(r?.notes.some((n) => n.id === 'links-capped'));
    assert.ok((r?.advice.length ?? 0) > 0);
  });

  test('very long text: only the first part is checked and the result says so', () => {
    const r = checkText(`${'word '.repeat(MAX_INPUT_CHARS / 5)} tail`, EN);
    assert.equal(r?.input.length, MAX_INPUT_CHARS);
    assert.notEqual(r?.display, 'safe');
    assert.ok(r?.notes.some((n) => n.id === 'truncated'));
  });

  test('the preview of the message is sanitised and short', () => {
    const r = checkText(`Hello‮ there ${'x'.repeat(1000)}`, EN);
    assert.ok(r?.preview.includes('<U+202E>'));
    assert.ok((r?.preview.length ?? 999) <= 300, 'capped (the spelled-out character adds a few)');
  });

  test('findings are translated with the engine and the app strings with the app catalog', () => {
    const es = checkText(LINKS.lookalike, { ...EN, locale: 'es' });
    const en = checkText(LINKS.lookalike, EN);
    assert.equal(es?.level, en?.level);
    assert.notEqual(es?.reasons[0]?.title, en?.reasons[0]?.title);
    assert.equal(es?.locale, 'es');
  });

  test('missing engine translations are admitted in a note', () => {
    const r = checkText(MESSAGES.parcel, { ...EN, locale: 'es' });
    assert.ok(r?.notes.some((n) => n.id === 'partly-english'));
    assert.ok(!checkText(MESSAGES.parcel, EN)?.notes.some((n) => n.id === 'partly-english'));
  });

  test('never throws on hostile input', () => {
    const inputs = ['\u0000\u0001\u0002', '%'.repeat(5000), 'http://'.repeat(3000), `${'a.'.repeat(4000)}com`, '𐏿\ud800', ':'.repeat(9000), 'https://[', 'javascript:', '@@@@://////', '\n'.repeat(20000)];
    for (const input of inputs) assert.doesNotThrow(() => checkText(input, EN));
  });
});

describe('checking a single link', () => {
  test('a plain link is safe', () => {
    const r = checkText(LINKS.plain, EN);
    assert.equal(r?.kind, 'link');
    assert.equal(r?.display, 'safe');
    assert.equal(r?.preview, '');
    assert.equal(r?.links[0]?.open?.friction, 'tap');
  });

  test('a link typed without a scheme is treated as https and gets no "not encrypted" warning', () => {
    const r = checkText('example.com/menu', EN);
    assert.equal(r?.links[0]?.view.href, 'https://example.com/menu');
    assert.equal(r?.links[0]?.view.shown, 'example.com/menu');
    assert.ok(!r?.reasons.some((x) => x.id === 'url.insecure-http'));
    assert.equal(r?.display, 'safe');
  });

  test('a look-alike link is high risk and opening needs the deliberate step', () => {
    const r = checkText(LINKS.lookalike, EN);
    assert.equal(r?.display, 'high');
    assert.equal(r?.reasons[0]?.about, 'paypa1.example');
    assert.equal(r?.links[0]?.open?.friction, 'deliberate');
    assert.equal(r?.reasons.filter((x) => x.id === 'url.lookalike-domain').length, 1, 'no duplicate reasons');
  });

  test('a look-alike made of foreign letters is critical and shows both spellings', () => {
    const r = checkText(LINKS.homograph, EN);
    assert.equal(r?.display, 'critical');
    assert.equal(r?.links[0]?.view.domain, 'xn--pple-43d.example');
    assert.ok(r?.links[0]?.view.domainUnicode);
  });

  test('a link that runs code is critical and can never be opened', () => {
    for (const link of [QR.script, QR.dataPage]) {
      const r = checkText(link, EN);
      assert.equal(r?.kind, 'link');
      assert.equal(r?.display, 'critical', link);
      assert.equal(r?.links[0]?.open, null);
      assert.equal(r?.links[0]?.refused, true);
      assert.equal(r?.links[0]?.does, t('qr.does.danger'));
    }
  });

  test('a pasted payment link shows who gets paid', () => {
    const r = checkText(QR.upi, EN);
    assert.equal(r?.kind, 'link');
    assert.ok(r?.links[0]?.does?.includes('Example Store'));
    assert.ok(r?.links[0]?.facts.some((f) => f.value.includes('499.00')));
    assert.equal(r?.links[0]?.open?.target, 'app');
  });
});
