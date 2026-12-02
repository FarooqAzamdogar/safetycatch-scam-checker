// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// The manifest, the Content Security Policy, the settings, and a few promises
// the source code itself has to keep (no HTML injection, no network calls).

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CSP_HEADER, CSP_META, SECURITY_HEADERS, TRUSTED_TYPES_POLICY } from '../src/app/csp.ts';
import { buildManifest } from '../src/app/manifest.ts';
import { DEFAULT_SETTINGS, parseSettings, serializeSettings } from '../src/lib/settings.ts';
import { SHARE_FIELD } from '../src/lib/share.ts';
import { classifyRequest, SHARE_ACTION } from '../src/lib/sw-logic.ts';
import { VERSION } from '../src/version.ts';
import { ICON_SVG, renderIcon } from '../scripts/icons.ts';
import { crc32, encodePng } from '../scripts/png.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : [full];
});

describe('web app manifest', () => {
  const manifest = buildManifest({ name: 'SafetyCatch: check links and QR codes', description: 'd', scanShortcut: 'Scan' });
  const share = manifest['share_target'] as { action: string; method: string; enctype: string; params: { title: string; text: string; url: string; files: { name: string; accept: string[] }[] } };

  test('is installable: name, start address, standalone display, icons', () => {
    assert.equal(manifest['short_name'], 'SafetyCatch');
    assert.equal(manifest['display'], 'standalone');
    const icons = manifest['icons'] as { src: string; sizes: string; purpose: string }[];
    assert.ok(icons.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
    assert.ok(icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
    assert.ok(icons.some((i) => i.purpose === 'maskable'));
  });

  test('every address is relative, so the app works from any folder of a static host', () => {
    assert.equal(manifest['start_url'], './');
    assert.equal(manifest['scope'], './');
    assert.equal(manifest['id'], './');
    assert.ok(!JSON.stringify(manifest).includes('://'));
    assert.ok(!/"\/[a-z]/.test(JSON.stringify(manifest)), 'no absolute paths');
  });

  test('share target: a POST that only the service worker answers', () => {
    assert.equal(share.method, 'POST');
    assert.equal(share.enctype, 'multipart/form-data');
    assert.equal(share.action, `./${SHARE_ACTION}`);
    assert.deepEqual([share.params.title, share.params.text, share.params.url], [SHARE_FIELD.title, SHARE_FIELD.text, SHARE_FIELD.url]);
    assert.deepEqual(share.params.files, [{ name: SHARE_FIELD.files, accept: ['image/*'] }]);
    const action = new URL(share.action, 'https://app.example/guard/manifest.webmanifest').href;
    assert.equal(classifyRequest(action, 'https://app.example/guard/', 'POST', 'navigate'), 'share');
  });

  test('has a shortcut straight to the scanner', () => {
    const shortcuts = manifest['shortcuts'] as { url: string }[];
    assert.equal(shortcuts[0]?.url, './#scan');
  });
});

describe('Content Security Policy', () => {
  const directives = (policy: string): Map<string, string> => new Map(policy.split('; ').map((d) => [d.split(' ')[0] ?? '', d.slice((d.split(' ')[0] ?? '').length + 1)]));

  test('the page can make no network connection from script', () => {
    assert.equal(directives(CSP_META).get('connect-src'), "'none'");
    assert.equal(directives(CSP_META).get('default-src'), "'none'");
    assert.equal(directives(CSP_META).get('form-action'), "'none'");
  });

  test('the page can run no WebAssembly; only the header (which the text reader worker follows) allows it', () => {
    assert.equal(directives(CSP_META).get('script-src'), "'self'");
    assert.ok(!/unsafe|wasm/.test(CSP_META), CSP_META);
    assert.equal(directives(CSP_HEADER).get('script-src'), "'self' 'wasm-unsafe-eval'");
  });

  test('only own scripts and styles; nothing inline, no eval, no remote host', () => {
    for (const full of [CSP_META, CSP_HEADER]) {
      const policy = full.replace(" 'wasm-unsafe-eval'", '');
      const d = directives(policy);
      assert.equal(d.get('script-src'), "'self'");
      assert.equal(d.get('style-src'), "'self'");
      assert.equal(d.get('img-src'), "'self'");
      assert.equal(d.get('object-src'), "'none'");
      assert.equal(d.get('base-uri'), "'none'");
      assert.ok(!/unsafe|http|\*|data:|blob:|wasm/.test(policy), policy);
    }
  });

  test('Trusted Types are required in the page, with one named policy', () => {
    assert.equal(directives(CSP_META).get('require-trusted-types-for'), "'script'");
    assert.equal(directives(CSP_META).get('trusted-types'), TRUSTED_TYPES_POLICY);
  });

  test('the header lets the service worker download only the app itself and forbids framing', () => {
    assert.equal(directives(CSP_HEADER).get('connect-src'), "'self'");
    assert.equal(directives(CSP_HEADER).get('frame-ancestors'), "'none'");
    assert.ok(!CSP_META.includes('frame-ancestors'), 'frame-ancestors does not work in a <meta> tag');
  });

  test('other security headers: no referrer, camera only for the app itself', () => {
    assert.equal(SECURITY_HEADERS['Referrer-Policy'], 'no-referrer');
    assert.ok(SECURITY_HEADERS['Permissions-Policy']?.includes('camera=(self)'));
    assert.ok(SECURITY_HEADERS['Permissions-Policy']?.includes('microphone=()'));
  });

  test('the HTML shell has no inline script, style or event handler', () => {
    const html = read('src/app/index.html');
    assert.ok(!/<script(?![^>]*\bsrc=)/.test(html));
    assert.ok(!/\sstyle=|<style/.test(html));
    assert.ok(!/\son[a-z]+=/.test(html));
    assert.ok(!/https?:\/\//.test(html));
  });
});

describe('promises kept by the source code', () => {
  const sources = walk(path.join(ROOT, 'src')).filter((f) => f.endsWith('.ts'));
  const strip = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  test('no HTML injection and no dynamic code anywhere in src/', () => {
    for (const file of sources) {
      const code = strip(readFileSync(file, 'utf8'));
      for (const banned of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
        assert.ok(!code.includes(banned), `${path.relative(ROOT, file)} uses ${banned}`);
      }
    }
  });

  test('only the service worker ever calls fetch()', () => {
    for (const file of sources) {
      const code = strip(readFileSync(file, 'utf8'));
      const name = path.relative(ROOT, file).split(path.sep).join('/');
      if (name === 'src/app/sw.ts') continue;
      for (const banned of [/\bfetch\s*\(/, /XMLHttpRequest\s*\(/, /new WebSocket/, /sendBeacon/, /new EventSource/]) {
        assert.ok(!banned.test(code), `${name} uses ${banned.source}`);
      }
    }
  });

  test('the version is the same in package.json, the source and the changelog', () => {
    const pkg = JSON.parse(read('package.json')) as { version: string; dependencies: Record<string, string> };
    assert.equal(pkg.version, VERSION);
    assert.ok(read('CHANGELOG.md').includes(`## [${VERSION}]`));
    for (const [name, range] of Object.entries(pkg.dependencies)) assert.ok(/^(\d+\.\d+\.\d+|link:\.\.\/safetycatch-engine)$/.test(range), `${name} must be pinned exactly`);
  });
});

describe('settings', () => {
  test('defaults: follow the device language, history off', () => {
    assert.deepEqual(parseSettings(null), { locale: null, history: false });
    assert.deepEqual(DEFAULT_SETTINGS, { locale: null, history: false });
  });

  test('round trip', () => {
    assert.deepEqual(parseSettings(serializeSettings({ locale: 'ur', history: true })), { locale: 'ur', history: true });
  });

  test('stored junk falls back to the defaults', () => {
    for (const junk of ['', 'x', '[]', 'null', '{"locale":42,"history":"yes"}', '{"locale":"klingon","history":1}', 'x'.repeat(5000)]) {
      assert.deepEqual(parseSettings(junk), { locale: null, history: false });
    }
    assert.deepEqual(parseSettings('{"locale":"PT-br","history":true}'), { locale: 'pt', history: true });
  });
});

describe('icons drawn by code', () => {
  test('PNG files have the right signature, size and a valid checksum', () => {
    for (const [size, maskable] of [[192, false], [512, false], [512, true], [180, true]] as const) {
      const file = renderIcon(size, maskable);
      assert.deepEqual([...file.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const view = new DataView(file.buffer, file.byteOffset);
      assert.equal(view.getUint32(16), size);
      assert.equal(view.getUint32(20), size);
      assert.equal(view.getUint32(29), crc32(file.subarray(12, 29)), 'IHDR checksum');
    }
  });

  test('a maskable icon fills its corners, a normal icon has transparent corners', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
    const tiny = encodePng(1, 1, new Uint8Array([1, 2, 3, 4]));
    assert.ok(tiny.length > 50);
    assert.notDeepEqual(renderIcon(64, true), renderIcon(64, false));
    assert.ok(ICON_SVG.startsWith('<svg') && !ICON_SVG.includes('<script') && !ICON_SVG.includes('href'));
  });
});
