// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Builds the installable web app into dist/ (a static site for any HTTPS host).
// Run with: npm run build
//
// Steps: bundle the page (small) and the background worker (engine + QR
// decoder) with esbuild, draw the icons, write the manifest, index.html (with
// the CSP), _headers, and the service worker with its precache list and a
// content-based version. Then check the output: the page code must contain no
// network or HTML-injection calls and no remote addresses.

import { ENGINE_VERSION } from 'actionguard-engine';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CSP_META, SECURITY_HEADERS } from '../src/app/csp.ts';
import { buildManifest, THEME_COLOR } from '../src/app/manifest.ts';
import { en } from '../src/lib/i18n/en.ts';
import { APP_NAME, VERSION } from '../src/version.ts';
import { ICON_SVG, renderIcon } from './icons.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const TARGET = ['es2022', 'chrome109', 'safari16.4', 'firefox115'];

/** Calls that must never appear in the code that runs in the page. */
const FORBIDDEN_IN_PAGE: readonly RegExp[] = [
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
  /\bsendBeacon\b/,
  /\bimportScripts\b/,
  /\binnerHTML\b/,
  /\bouterHTML\b/,
  /\binsertAdjacentHTML\b/,
  /\bdocument\.write\b/,
  /\beval\s*\(/,
  /\bnew Function\b/,
];
/** The only absolute address allowed in page code: the SVG namespace (a name, never fetched). */
const ALLOWED_ADDRESSES: readonly string[] = ['http://www.w3.org/2000/svg'];

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function renderIndex(): Promise<string> {
  const template = await readFile(path.join(ROOT, 'src', 'app', 'index.html'), 'utf8');
  const values: Readonly<Record<string, string>> = {
    CSP: CSP_META,
    THEME: THEME_COLOR,
    NAME: APP_NAME,
    DESCRIPTION: en['app.description'],
    SKIP: en['app.skip'],
    TAGLINE: en['app.tagline'],
    LOADING: en['app.loading'],
    NAV: en['nav.label'],
    NOSCRIPT: en['app.noscript'],
  };
  const html = template.replace(/\{\{([A-Z]+)\}\}/g, (_m, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`index.html: unknown placeholder {{${key}}}`);
    return escapeHtml(value);
  });
  if (html.includes('{{') || html.includes('}}')) throw new Error('index.html: a placeholder was left unfilled');
  return html;
}

/** The notices and licence texts of everything that is shipped, as one text file. */
async function licenseNotices(): Promise<string> {
  const engine = path.join(ROOT, 'node_modules', 'actionguard-engine');
  const first = async (candidates: string[]): Promise<string> => {
    for (const file of candidates) {
      try {
        return await readFile(file, 'utf8');
      } catch {
        /* try the next place */
      }
    }
    throw new Error(`licence file not found: ${candidates.join(' or ')}`);
  };
  const rule = `
${'='.repeat(79)}
`;
  const parts: [string, string][] = [
    ['ActionGuard Mobile: NOTICE', await readFile(path.join(ROOT, 'NOTICE'), 'utf8')],
    ['actionguard-engine: NOTICE', await readFile(path.join(engine, 'NOTICE'), 'utf8')],
    ['qr: MIT License', await readFile(path.join(ROOT, 'node_modules', 'qr', 'LICENSE-MIT'), 'utf8')],
    ['tldts and tldts-core: MIT License', await first([path.join(engine, 'node_modules', 'tldts', 'LICENSE'), path.join(ROOT, 'node_modules', 'tldts', 'LICENSE')])],
    ['ActionGuard Mobile and actionguard-engine: Apache License 2.0', await readFile(path.join(ROOT, 'LICENSE'), 'utf8')],
  ];
  return parts.map(([title, text]) => `${rule}${title}${rule}
${text.trim()}
`).join('');
}

async function listFiles(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

async function main(): Promise<void> {
  const t0 = Date.now();
  await rm(DIST, { recursive: true, force: true });
  await mkdir(path.join(DIST, 'icons'), { recursive: true });

  // 1. The page: interface only. Each language is a separate small file.
  await build({
    absWorkingDir: ROOT,
    entryPoints: { app: 'src/app/main.ts' },
    outdir: DIST,
    bundle: true,
    format: 'esm',
    splitting: true,
    minify: true,
    platform: 'browser',
    target: TARGET,
    chunkNames: 'chunks/[name]-[hash]',
    // Keep Arabic, Hindi and Urdu text as UTF-8 instead of escape sequences (a
    // third of the size). Module scripts and workers are always read as UTF-8.
    charset: 'utf8',
    define: { __ENGINE_VERSION__: JSON.stringify(ENGINE_VERSION) },
    legalComments: 'eof',
    logLevel: 'warning',
  });
  // 2. The background worker (a module worker): the detection engine, plus the
  //    QR decoder as a separate file that is loaded only when it is needed.
  await build({
    absWorkingDir: ROOT,
    entryPoints: { checker: 'src/app/worker.ts' },
    outdir: DIST,
    bundle: true,
    format: 'esm',
    splitting: true,
    chunkNames: 'worker/[name]-[hash]',
    minify: true,
    charset: 'utf8',
    platform: 'browser',
    target: TARGET,
    legalComments: 'eof',
    logLevel: 'warning',
  });
  await build({
    absWorkingDir: ROOT,
    entryPoints: { app: 'src/app/styles.css' },
    outdir: DIST,
    bundle: true,
    minify: true,
    target: TARGET,
    logLevel: 'warning',
  });

  // 3. Icons (drawn by code), manifest, index.html, headers for static hosts.
  await writeFile(path.join(DIST, 'icons', 'icon.svg'), ICON_SVG);
  await writeFile(path.join(DIST, 'icons', 'icon-192.png'), renderIcon(192, false));
  await writeFile(path.join(DIST, 'icons', 'icon-512.png'), renderIcon(512, false));
  await writeFile(path.join(DIST, 'icons', 'icon-maskable-512.png'), renderIcon(512, true));
  await writeFile(path.join(DIST, 'icons', 'apple-touch-icon.png'), renderIcon(180, true));
  const manifest = buildManifest({ name: en['app.fullName'], description: en['app.description'], scanShortcut: en['check.scanCta'] });
  await writeFile(path.join(DIST, 'manifest.webmanifest'), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(path.join(DIST, 'index.html'), await renderIndex());
  const headerLines = Object.entries(SECURITY_HEADERS).map(([k, v]) => `  ${k}: ${v}`);
  await writeFile(path.join(DIST, '_headers'), `/*\n${headerLines.join('\n')}\n/sw.js\n  Cache-Control: no-cache\n/index.html\n  Cache-Control: no-cache\n`);
  // GitHub Pages: serve the files as they are (no Jekyll processing).
  await writeFile(path.join(DIST, '.nojekyll'), '');
  await writeFile(path.join(DIST, 'licenses.txt'), await licenseNotices());

  // 4. Service worker with the precache list and a content-based version.
  const files = (await listFiles(DIST)).filter((f) => f !== '_headers' && f !== '.nojekyll' && !f.endsWith('.map'));
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(await readFile(path.join(DIST, f)));
  const version = `${VERSION}-${hash.digest('hex').slice(0, 12)}`;
  await build({
    absWorkingDir: ROOT,
    entryPoints: ['src/app/sw.ts'],
    outfile: path.join(DIST, 'sw.js'),
    bundle: true,
    format: 'iife',
    minify: true,
    charset: 'utf8',
    target: TARGET,
    define: { __AG_VERSION__: JSON.stringify(version), __AG_FILES__: JSON.stringify(files.map((f) => `./${f}`)) },
    logLevel: 'warning',
  });

  // 5. Checks on what the page will run.
  const pageFiles = files.filter((f) => f === 'app.js' || f === 'index.html' || f === 'app.css' || f === 'manifest.webmanifest' || f.startsWith('chunks/'));
  for (const f of pageFiles) {
    const text = await readFile(path.join(DIST, f), 'utf8');
    if (f.endsWith('.js')) {
      for (const re of FORBIDDEN_IN_PAGE) if (re.test(text)) throw new Error(`Safety check failed: ${f} contains ${re.source}`);
    }
    for (const m of text.matchAll(/https?:\/\/[^\s"'`<>)\\]+/g)) {
      if (!ALLOWED_ADDRESSES.includes(m[0])) throw new Error(`Privacy check failed: ${f} mentions ${m[0]}`);
    }
  }
  const index = await readFile(path.join(DIST, 'index.html'), 'utf8');
  if (/<script(?![^>]*\bsrc="app\.js")/.test(index) || /\son[a-z]+\s*=/.test(index) || /style\s*=/.test(index)) {
    throw new Error('Safety check failed: index.html has an inline script, inline style or event-handler attribute');
  }

  // Summary.
  const sizes: { file: string; raw: number; gzip: number }[] = [];
  for (const f of [...files, 'sw.js']) {
    const bytes = await readFile(path.join(DIST, f));
    sizes.push({ file: f, raw: (await stat(path.join(DIST, f))).size, gzip: gzipSync(bytes, { level: 9 }).length });
  }
  const kb = (n: number): string => `${(n / 1024).toFixed(1)} kB`;
  const sum = (list: typeof sizes, key: 'raw' | 'gzip'): number => list.reduce((a, s) => a + s[key], 0);
  const group = (name: string, test: (f: string) => boolean): void => {
    const list = sizes.filter((s) => test(s.file));
    console.log(`  ${name.padEnd(34)} ${kb(sum(list, 'raw')).padStart(10)}  ${kb(sum(list, 'gzip')).padStart(10)} gzip  (${list.length} file${list.length === 1 ? '' : 's'})`);
  };
  console.log(`Built ${APP_NAME} Mobile ${version} (engine ${ENGINE_VERSION}) in ${Date.now() - t0} ms -> dist/`);
  group('page: app.js + app.css + index.html', (f) => f === 'app.js' || f === 'app.css' || f === 'index.html');
  group('camera code (loaded on first scan)', (f) => f.startsWith('chunks/scanner'));
  group('languages (loaded one at a time)', (f) => f.startsWith('chunks/') && !f.startsWith('chunks/scanner'));
  group('worker: detection engine', (f) => f === 'checker.js' || (f.startsWith('worker/') && !f.includes('qr-decode')));
  group('worker: QR decoder (only if needed)', (f) => f.startsWith('worker/') && f.includes('qr-decode'));
  group('service worker', (f) => f === 'sw.js');
  group('icons, manifest, licence notices', (f) => f.startsWith('icons/') || f === 'manifest.webmanifest' || f === 'licenses.txt');
  group('total download', () => true);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
