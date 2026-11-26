// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SUPPORTED_LOCALES } from 'actionguard-engine';
import { ar } from '../src/lib/i18n/ar.ts';
import { es } from '../src/lib/i18n/es.ts';
import { fr } from '../src/lib/i18n/fr.ts';
import { hi } from '../src/lib/i18n/hi.ts';
import { id } from '../src/lib/i18n/id.ts';
import { type Catalog, DEFAULT_LOCALE, dirOf, en, format, localeInfo, LOCALES, makeTranslator, matchLocale, type MessageKey, pickLocale, placeholders } from '../src/lib/i18n/index.ts';
import { pt } from '../src/lib/i18n/pt.ts';
import { ur } from '../src/lib/i18n/ur.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOGS: Readonly<Record<string, Catalog>> = { en, es, fr, pt, ar, hi, ur, id };
const KEYS = Object.keys(en) as MessageKey[];

/** Scripts a translation is expected to be written in. */
const SCRIPT: Readonly<Record<string, RegExp>> = {
  ar: /\p{Script=Arabic}/u,
  ur: /\p{Script=Arabic}/u,
  hi: /\p{Script=Devanagari}/u,
};

describe('message catalogs', () => {
  test('the app offers exactly the languages the engine can translate findings into', () => {
    assert.deepEqual(LOCALES.map((l) => l.code).sort(), [...SUPPORTED_LOCALES].sort());
    assert.deepEqual(Object.keys(CATALOGS).sort(), LOCALES.map((l) => l.code).sort());
  });

  for (const [code, catalog] of Object.entries(CATALOGS)) {
    test(`${code}: has every key and nothing else`, () => {
      assert.deepEqual(Object.keys(catalog).sort(), [...KEYS].sort());
    });

    test(`${code}: no empty strings, same placeholders as English`, () => {
      for (const key of KEYS) {
        const value = catalog[key];
        assert.ok(typeof value === 'string' && value.trim().length > 0, `${code} ${key} is empty`);
        assert.deepEqual(placeholders(value), placeholders(en[key]), `${code} ${key} placeholders`);
        assert.ok(!/[‪-‮⁦-⁩‎‏]/.test(value), `${code} ${key} contains a direction control character`);
        assert.equal(value, value.trim(), `${code} ${key} has stray spaces`);
      }
    });
  }

  for (const [code, catalog] of Object.entries(CATALOGS)) {
    if (code === 'en') continue;
    test(`${code}: is really translated`, () => {
      // A few strings are legitimately the same in every language (brand and platform names).
      const same = KEYS.filter((k) => catalog[k] === en[k]);
      assert.ok(same.length <= 8, `${code}: ${same.length} strings equal English: ${same.join(', ')}`);
      const script = SCRIPT[code];
      if (script) {
        const latinOnly = KEYS.filter((k) => !script.test(catalog[k]));
        assert.ok(latinOnly.length <= 2, `${code}: not in the expected script: ${latinOnly.join(', ')}`);
      }
    });
  }

  test('every language keeps the product name unchanged', () => {
    for (const [code, catalog] of Object.entries(CATALOGS)) {
      assert.ok(catalog['app.fullName'].includes('ActionGuard'), code);
      assert.ok(catalog['more.installButton'].includes('ActionGuard'), code);
    }
  });

  test('translations other than English are flagged as needing native review', () => {
    for (const info of LOCALES) assert.equal(info.reviewed, info.code === 'en', info.code);
    for (const code of Object.keys(CATALOGS)) {
      if (code === 'en') continue;
      const source = readFileSync(path.join(ROOT, 'src', 'lib', 'i18n', `${code}.ts`), 'utf8');
      assert.ok(/MACHINE TRANSLATION: needs review by a native speaker/.test(source), `${code}.ts must carry the review notice`);
      assert.ok(catalog(code)['more.reviewNote'].length > 20);
    }
  });

  test('every key is used by the app (nothing for translators to translate in vain)', () => {
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
    const code = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'scripts'))]
      .filter((f) => f.endsWith('.ts') && !f.includes(`${path.sep}i18n${path.sep}`))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const dynamic = ['level.', 'verdict.', 'result.checked.']; // built from a level or a kind
    const unused = KEYS.filter((k) => !code.includes(`'${k}'`) && !dynamic.some((p) => k.startsWith(p)));
    assert.deepEqual(unused, []);
  });
});

function catalog(code: string): Catalog {
  return CATALOGS[code] as Catalog;
}

describe('choosing the language', () => {
  test('follows the browser when nothing is saved', () => {
    assert.equal(pickLocale(['fr-CA', 'en-US']), 'fr');
    assert.equal(pickLocale(['de-DE', 'pt-BR', 'en']), 'pt');
    assert.equal(pickLocale(['ur-PK']), 'ur');
    assert.equal(pickLocale(['hi_IN']), 'hi');
    assert.equal(pickLocale(['ID']), 'id');
  });

  test('falls back to English', () => {
    assert.equal(pickLocale([]), DEFAULT_LOCALE);
    assert.equal(pickLocale(['de', 'ja', 'zh-Hant']), 'en');
    assert.equal(pickLocale([undefined, 42, null, '']), 'en');
  });

  test('a saved choice wins, an unknown saved choice is ignored', () => {
    assert.equal(pickLocale(['fr'], 'ar'), 'ar');
    assert.equal(pickLocale(['fr'], 'xx'), 'fr');
    assert.equal(pickLocale(['fr'], null), 'fr');
  });

  test('Arabic and Urdu are right-to-left, everything else left-to-right', () => {
    assert.deepEqual(LOCALES.filter((l) => l.dir === 'rtl').map((l) => l.code).sort(), ['ar', 'ur']);
    assert.equal(dirOf('ar'), 'rtl');
    assert.equal(dirOf('ur'), 'rtl');
    assert.equal(dirOf('hi'), 'ltr');
    assert.equal(dirOf('nope'), 'ltr');
  });

  test('language names are shown in their own language', () => {
    assert.equal(localeInfo('es')?.name, 'Español');
    assert.ok(/\p{Script=Arabic}/u.test(localeInfo('ur')?.name ?? ''));
    assert.equal(matchLocale('EN-gb'), 'en');
    assert.equal(matchLocale('tlh'), undefined);
  });
});

describe('filling in messages', () => {
  test('text values are isolated so they cannot reorder the sentence', () => {
    assert.equal(format('Pay {payee} now', { payee: 'Shop' }), 'Pay ⁨Shop⁩ now');
    assert.equal(format('{a}{b}', { a: 'x', b: 'y' }), '⁨x⁩⁨y⁩');
  });

  test('numbers are inserted as they are, missing values become empty', () => {
    assert.equal(format('{count} codes', { count: 3 }), '3 codes');
    assert.equal(format('Hi {name}!'), 'Hi !');
  });

  test('a value cannot smuggle in another placeholder', () => {
    assert.equal(format('{a}', { a: '{b}', b: 'SECRET' }), '⁨{b}⁩');
  });

  test('placeholders are listed once, sorted', () => {
    assert.deepEqual(placeholders('{b} {a} {b}'), ['a', 'b']);
    assert.deepEqual(placeholders('no placeholders'), []);
  });

  test('missing translations fall back to English, then to the key', () => {
    const t = makeTranslator({ 'nav.check': 'Revisar' });
    assert.equal(t('nav.check'), 'Revisar');
    assert.equal(t('nav.more'), 'More');
    assert.equal(makeTranslator({}, {} as Catalog)('nav.more'), 'nav.more');
  });
});
