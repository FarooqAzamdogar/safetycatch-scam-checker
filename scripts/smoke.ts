// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// End-to-end smoke test of the built app in a real headless browser (Chrome
// or Edge), driven through the Chrome DevTools Protocol with a temporary
// profile. No test framework, no dependencies. Not part of `npm run check`
// (it needs a browser); run it with:  npm run build && npm run smoke
//
// It checks: the app installs its service worker and keeps working after the
// web server is shut down; pasted scam text is rated high and an ordinary
// message safe; shared text arrives through the address (GET) and through the
// service worker (POST, also with a picture); QR pictures drawn by the test's
// own encoder are decoded by the bundled fallback decoder and classified;
// the camera path works with Chrome's fake camera; nothing is opened without a
// tap and risky links need the deliberate step; languages and right-to-left
// layout; the 320 px layout; the optional history; and that the Content
// Security Policy blocks every outbound request.
//
// Set SMOKE_SCREENSHOTS=<folder> to save phone-sized screenshots.
//
// Set SMOKE_URL=<address of the app's folder> to test a deployed copy instead
// of dist/ (for example https://safetycatch.github.io/safetycatch-scam-checker/).
// The browser is then switched to offline mode where the local run shuts its
// server down. Run it only against a site you may test: it uses the site like a
// visitor would, and downloads the text reader (about 8 MB) once.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blank, encodeQr, paste, type Picture, renderQr } from '../test/helpers/qr-encode.ts';
import { LINKS, MESSAGES, QR } from '../test/helpers/samples.ts';
import { encodeY4m } from '../test/helpers/y4m.ts';
import { launchBrowser } from './browser.ts';
import { encodePng } from './png.ts';
import { startServer } from './serve.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Json = Record<string, unknown>;
interface CdpEvent {
  method: string;
  params: Json;
  sessionId?: string;
}

class Cdp {
  private readonly ws: WebSocket;
  private nextId = 0;
  private readonly pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  readonly events: CdpEvent[] = [];
  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev: MessageEvent) => {
      const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Json; error?: { message: string }; method?: string; params?: Json; sessionId?: string };
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(msg.error.message));
        else p?.resolve(msg.result ?? {});
      } else if (msg.method) {
        this.events.push({ method: msg.method, params: msg.params ?? {}, ...(msg.sessionId ? { sessionId: msg.sessionId } : {}) });
      }
    });
  }
  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.addEventListener('open', () => resolve(new Cdp(ws)));
      ws.addEventListener('error', () => reject(new Error('could not connect to the browser')));
    });
  }
  send(method: string, params: Json = {}, sessionId?: string): Promise<Json> {
    const id = ++this.nextId;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  close(): void {
    this.ws.close();
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const png = (p: Picture): Uint8Array => encodePng(p.width, p.height, p.data);
/** An Urdu scam text message (bank account blocked, send your card number and PIN), line by line. */
const URDU_LINES = ['آپ کا بینک اکاؤنٹ بند کر دیا گیا ہے۔', 'اپنا اے ٹی ایم کارڈ نمبر اور پن کوڈ', 'فوری طور پر اس نمبر پر بھیجیں', '03001234567'];
/** A scam text message as it would look in a screenshot, line by line. */
const SCREENSHOT_LINES = ['Your parcel is on hold at the depot.', 'Pay the customs fee of $2.99 today', 'or it will be returned to the sender:', 'http://post-delivery-fee.example/pay', 'Reply STOP to opt out.'];

async function main(): Promise<void> {
  const results: { name: string; ok: boolean; detail: string }[] = [];
  const check = (name: string, ok: boolean, detail = ''): void => {
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  };

  // Test pictures, drawn here by the test's own QR encoder (see test/helpers/qr-encode.ts).
  // They get their own folder: the browser's own folder is made (and cleaned up) by launchBrowser.
  const work = mkdtempSync(path.join(tmpdir(), 'safetycatch-scam-checker-files-'));
  const files = {
    deviceLink: path.join(work, 'qr-device-link.png'),
    plainUrl: path.join(work, 'qr-plain-url.png'),
    twoCodes: path.join(work, 'two-codes.png'),
    noCode: path.join(work, 'no-code.png'),
    notPicture: path.join(work, 'not-a-picture.png'),
    textShot: path.join(work, 'message-screenshot.png'),
    urduShot: path.join(work, 'message-screenshot-urdu.png'),
    camera: path.join(work, 'camera.y4m'),
  };
  // A phone screenshot with a "link a device" code in it.
  const screenshotPicture = blank(720, 1280, 246);
  for (let y = 120; y < 420; y += 60) paste(screenshotPicture, blank(480, 14, 70), 60, y);
  paste(screenshotPicture, renderQr(encodeQr(QR.signal), { scale: 6 }), 150, 520);
  writeFileSync(files.deviceLink, png(screenshotPicture));
  writeFileSync(files.plainUrl, png(renderQr(encodeQr(QR.plainUrl), { scale: 8 })));
  const two = blank(900, 500);
  paste(two, renderQr(encodeQr(QR.plainUrl), { scale: 5 }), 20, 40);
  paste(two, renderQr(encodeQr(QR.upiLure), { scale: 4 }), 400, 30);
  writeFileSync(files.twoCodes, png(two));
  writeFileSync(files.noCode, png(blank(400, 300, 180)));
  writeFileSync(files.notPicture, 'this is not a picture');
  const cameraFrame = blank(640, 480, 205);
  paste(cameraFrame, renderQr(encodeQr(QR.whatsapp), { scale: 5 }), 150, 60);
  writeFileSync(files.camera, encodeY4m(cameraFrame));

  const remote = process.env['SMOKE_URL'];
  const server = remote ? null : await startServer(path.join(ROOT, 'dist'), 0, '127.0.0.1');
  const appUrl = remote ? (remote.endsWith('/') ? remote : `${remote}/`) : (server?.url ?? '').replace('localhost', '127.0.0.1');
  const origin = new URL(appUrl).origin;
  if (remote) console.log(`Testing the deployed app at ${appUrl}`);
  // The whole browser process tree is closed and its temporary profile deleted
  // when the test passes, fails, throws or is stopped with Ctrl+C (scripts/browser.ts).
  const browser = await launchBrowser('safetycatch-scam-checker-smoke-', [
    '--enable-unsafe-swiftshader',
    // A fake camera that plays a file, and no permission prompt for it.
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-video-capture=${files.camera}`,
    // Extra flags, for example SMOKE_CHROME_ARGS="--no-sandbox" inside containers.
    ...(process.env['SMOKE_CHROME_ARGS'] ?? '').split(' ').filter((a) => a.length > 0),
  ]);
  const cdp = await Cdp.connect(browser.wsUrl);
  let serverClosed = false;
  try {
    const { targetId } = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
    const { sessionId } = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
    const s = (method: string, params: Json = {}): Promise<Json> => cdp.send(method, params, sessionId);
    for (const d of ['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable', 'DOM.enable']) await s(d);
    // Attach to the page's background worker too, so the test can look inside it.
    await s('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    await cdp.send('Browser.grantPermissions', { origin, permissions: ['videoCapture', 'clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => undefined);
    const phone = (width: number, height: number): Promise<Json> => s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    await phone(412, 915);
    // SMOKE_THEME=light or dark fixes the colour theme (useful together with SMOKE_SCREENSHOTS).
    const theme = process.env['SMOKE_THEME'];
    if (theme === 'light' || theme === 'dark') await s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    // Windows and Linux Chrome have no built-in barcode detector, but macOS and
    // Android do: remove it so the bundled fallback decoder is always the one tested.
    // One part of the test (6b) installs a stand-in detector instead, by setting a flag in storage.
    await s('Page.addScriptToEvaluateOnNewDocument', {
      source: `try {
        const fake = localStorage.getItem('smoke-native');
        if (fake) globalThis.BarcodeDetector = class { static getSupportedFormats() { return Promise.resolve(['qr_code']); } detect() { return Promise.resolve([{ rawValue: fake }]); } };
        else delete globalThis.BarcodeDetector;
      } catch (e) { try { delete globalThis.BarcodeDetector; } catch (e2) {} }`,
    });
    // Note when the page starts its background worker (the detection engine), to check that this happens after the first paint.
    await s('Page.addScriptToEvaluateOnNewDocument', {
      source: `globalThis.__workerAt = null; { const W = globalThis.Worker; if (W) globalThis.Worker = class extends W { constructor(...a) { if (globalThis.__workerAt === null) globalThis.__workerAt = performance.now(); super(...a); } }; }`,
    });

    const shotDir = process.env['SMOKE_SCREENSHOTS'];
    if (shotDir) mkdirSync(shotDir, { recursive: true });
    const screenshot = async (name: string): Promise<void> => {
      if (!shotDir) return;
      const shot = (await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })) as { data: string };
      writeFileSync(path.join(shotDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };
    const evaluate = async <T>(expression: string): Promise<T> => {
      const r = (await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })) as { result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } };
      if (r.exceptionDetails) throw new Error(`evaluate failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
      return r.result.value;
    };
    const waitFor = async (expression: string, timeoutMs = 20000): Promise<boolean> => {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        if (await evaluate<boolean>(`Boolean(${expression})`).catch(() => false)) return true;
        await sleep(100);
      }
      return false;
    };
    const load = async (url: string): Promise<void> => {
      await s('Page.navigate', { url });
      await waitFor(`document.readyState === 'complete' && location.href !== 'about:blank'`, 15000);
    };
    const setFiles = async (selector: string, paths: string[]): Promise<void> => {
      const { root } = (await s('DOM.getDocument')) as { root: { nodeId: number } };
      const { nodeId } = (await s('DOM.querySelector', { nodeId: root.nodeId, selector })) as { nodeId: number };
      await s('DOM.setFileInputFiles', { nodeId, files: paths });
    };
    const js = (value: unknown): string => JSON.stringify(value);
    const RESULT = `document.querySelector('section.result')`;
    const level = (): Promise<string> => evaluate<string>(`${RESULT}?.dataset.level ?? ''`);
    const goto = async (route: string, ready: string): Promise<void> => {
      await evaluate(`location.hash = ${js(route)}`);
      await waitFor(`document.querySelector(${js(ready)})`, 5000);
    };
    const checkText = async (text: string): Promise<boolean> => {
      await goto('check', '#check-input');
      await evaluate(`(() => { const i = document.querySelector('#check-input'); i.value = ${js(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#check-submit').click(); })()`);
      return waitFor(`${RESULT} && location.hash === '#result'`, 30000);
    };
    const scanFile = async (file: string): Promise<void> => {
      await goto('scan', '#scan-file');
      await setFiles('#scan-file', [file]);
    };
    /** DevTools session of the page's current background worker, if any. */
    const currentWorker = (): string | undefined => {
      const gone = new Set(cdp.events.filter((e) => e.method === 'Target.detachedFromTarget').map((e) => String(e.params['sessionId'])));
      const sessions = cdp.events
        .filter((e) => e.method === 'Target.attachedToTarget' && String((e.params['targetInfo'] as Json)['type']) === 'worker' && String((e.params['targetInfo'] as Json)['url']).endsWith('checker.js'))
        .map((e) => String(e.params['sessionId']))
        .filter((id) => !gone.has(id));
      return sessions[sessions.length - 1];
    };
    const inWorker = async (expression: string): Promise<string> => {
      const session = currentWorker();
      if (!session) return 'worker not found';
      const r = (await cdp.send('Runtime.evaluate', { expression, returnByValue: true }, session)) as { result: { value: unknown } };
      return String(r.result.value);
    };
    const loaded = (part: string): string => `performance.getEntriesByType('resource').some((e) => e.name.includes(${js(part)}))`;
    const errorsSoFar = (): string[] =>
      cdp.events
        .filter(
          (e) =>
            e.method === 'Runtime.exceptionThrown' ||
            (e.method === 'Log.entryAdded' && String((e.params['entry'] as Json)['level']) === 'error') ||
            (e.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(String(e.params['type']))),
        )
        .map((e) => JSON.stringify(e.params));

    // ---- 1. First visit (online): install and store everything -------------------------
    await load(appUrl);
    check('app loads', await waitFor(`document.querySelector('#view-title')?.textContent === 'Check a message or link'`));
    await waitFor(`globalThis.__workerAt !== null`, 10000);
    // On a busy machine the paint timing entry can be recorded a moment after the page answers.
    await waitFor(`performance.getEntriesByName('first-contentful-paint').length > 0`, 5000);
    const paint = await evaluate<{ fcp: number | null; worker: number | null }>(`({ fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null, worker: globalThis.__workerAt })`);
    check('the detection engine starts only after the first screen is painted', paint.fcp !== null && paint.worker !== null && paint.worker >= paint.fcp, `first paint ${Math.round(paint.fcp ?? -1)} ms, engine worker ${Math.round(paint.worker ?? -1)} ms`);
    check('service worker installed and offline copy stored', await waitFor(`document.documentElement.dataset.offlineReady === 'true'`, 30000));
    check('built-in barcode detector is absent, so the bundled decoder is the one under test', await evaluate<boolean>(`typeof BarcodeDetector === 'undefined'`));
    const manifest = (await s('Page.getAppManifest')) as { url: string; errors: unknown[]; data?: string };
    const parsed = JSON.parse(manifest.data ?? '{}') as { share_target?: { method?: string; action?: string; params?: { files?: unknown[] } }; icons?: unknown[] };
    check('web app manifest is valid and declares the share target', manifest.errors.length === 0 && parsed.share_target?.method === 'POST' && (parsed.share_target.params?.files?.length ?? 0) === 1 && (parsed.icons?.length ?? 0) >= 3, JSON.stringify(manifest.errors).slice(0, 200));
    const installability = (await s('Page.getInstallabilityErrors').catch(() => ({ installabilityErrors: [{ errorId: 'not-available' }] }))) as { installabilityErrors: { errorId: string }[] };
    const blocking = installability.installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito');
    check('browser reports the app as installable', blocking.length === 0, blocking.join(', '));
    await screenshot('1-check');

    // ---- 1b. Read the text in a screenshot (first use: the reader is downloaded from the app's own site) ----
    // The screenshot is drawn by the browser itself (the test has no font of its own).
    const shot = await evaluate<string>(`(() => {
      const c = document.createElement('canvas'); c.width = 900; c.height = 520;
      const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#111111'; x.font = '34px Arial, sans-serif';
      ${js(SCREENSHOT_LINES)}.forEach((line, i) => x.fillText(line, 40, 80 + i * 60));
      return c.toDataURL('image/png');
    })()`);
    writeFileSync(files.textShot, Buffer.from(shot.slice(shot.indexOf(',') + 1), 'base64'));
    const readerRequests = (): string[] => cdp.events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => String((e.params['request'] as Json)['url'])).filter((u) => u.includes('/ocr/'));
    check('the text reader is not part of the first download', readerRequests().length === 0 && (await evaluate<boolean>(`caches.keys().then((keys) => !keys.some((k) => k.includes('-ocr-')))`)));
    await scanFile(files.textShot);
    check('screenshot without a code: the app offers to read its text and says what that costs', (await waitFor(`document.querySelector('#scan-status')?.textContent.includes('No QR code was found') && !document.querySelector('#scan-read').closest('.read-text').hidden`, 30000)) && (await evaluate<boolean>(`document.querySelector('#scan-read-hint').textContent.includes('MB') && document.querySelector('#scan-read-hint').textContent.includes('never leaves')`)));
    const tRead = Date.now();
    await evaluate(`document.querySelector('#scan-read').click()`);
    const readOk = await waitFor(`${RESULT} && ${RESULT}.dataset.kind === 'message' && ${RESULT}.dataset.source === 'picture'`, 40000);
    check('the text in the screenshot is read on the device and checked', readOk, readOk ? `first use, with download: ${Date.now() - tRead} ms` : `${await evaluate<string>(`document.querySelector('#scan-status')?.textContent ?? ''`)} | requests: ${readerRequests().map((u) => u.slice(origin.length)).join(' ')} | ${errorsSoFar().join(' ').slice(0, 1500)}`);
    if (!readOk) throw new Error('the text reader did not work; stopping here');
    const readLevel = await level();
    check('the scam message in the screenshot is rated high or critical', readLevel === 'high' || readLevel === 'critical', readLevel);
    check('the result says the text was read from a picture', await evaluate<boolean>(`${RESULT}.querySelector('[data-note=from-picture]') !== null`));
    await evaluate(`location.hash = 'check'`);
    await waitFor(`document.querySelector('#check-input')`, 5000);
    const readBack = await evaluate<string>(`document.querySelector('#check-input').value`);
    check('the text that was read is in the box to see and correct', readBack.includes('parcel') && readBack.includes('post-delivery-fee.example'), readBack.split(String.fromCharCode(10)).join(' | ').slice(0, 200));
    const readerStored = await evaluate<string[]>(`caches.keys().then((keys) => keys.find((k) => k.includes('-ocr-'))).then((name) => (name ? caches.open(name).then((c) => c.keys()).then((list) => list.map((r) => r.url)) : []))`);
    check('only the reader and the needed language were stored, all from the app itself', readerStored.length === 3 && readerStored.every((u) => u.startsWith(`${appUrl}ocr/`)) && readerStored.some((u) => u.endsWith('eng.traineddata.gz')) && readerRequests().every((u) => u.startsWith(origin)), readerStored.map((u) => u.slice(origin.length)).join(' '));

    // The same in Urdu: right-to-left letters need the Urdu reading data (downloaded now) and are harder to read.
    await goto('more', '#language');
    await evaluate(`(() => { const sel = document.querySelector('#language'); sel.value = 'ur'; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor(`document.documentElement.lang === 'ur'`, 5000);
    const urduShot = await evaluate<string>(`(() => {
      const c = document.createElement('canvas'); c.width = 900; c.height = 420;
      const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#111111'; x.font = '38px "Segoe UI", Tahoma, Arial, sans-serif'; x.direction = 'rtl'; x.textAlign = 'right';
      ${js(URDU_LINES)}.forEach((line, i) => x.fillText(line, 860, 80 + i * 80));
      return c.toDataURL('image/png');
    })()`);
    writeFileSync(files.urduShot, Buffer.from(urduShot.slice(urduShot.indexOf(',') + 1), 'base64'));
    await scanFile(files.urduShot);
    await waitFor(`!document.querySelector('#scan-read').closest('.read-text').hidden`, 30000);
    await evaluate(`document.querySelector('#scan-read').click()`);
    const urduOk = await waitFor(`${RESULT} && ${RESULT}.dataset.kind === 'message' && ${RESULT}.dataset.source === 'picture'`, 60000);
    const urduLevel = await level();
    await evaluate(`location.hash = 'check'`);
    await waitFor(`document.querySelector('#check-input')`, 5000);
    const urduRead = urduOk ? await evaluate<string>(`document.querySelector('#check-input').value`) : '';
    const urduWords = URDU_LINES.join(' ').replace(/۔/g, '').split(' ');
    const urduFound = urduWords.filter((w) => urduRead.includes(w)).length;
    check('an Urdu screenshot is read with the Urdu data', urduOk && urduFound >= 20, `${urduFound} of ${urduWords.length} words read exactly; level ${urduLevel}; read: ${urduRead.split(String.fromCharCode(10)).join(' | ')}`);
    await goto('more', '#language');
    await evaluate(`(() => { const sel = document.querySelector('#language'); sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor(`document.documentElement.lang === 'en'`, 5000);
    await goto('check', '#check-input');
    await evaluate(`(() => { const i = document.querySelector('#check-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);

    // ---- 2. Shut the server down: everything from here on is offline -------------------
    if (server) {
      await server.close();
      serverClosed = true;
    } else {
      // A deployed site cannot be shut down: switch the page and every attached worker
      // (the service worker included) to offline mode instead.
      const offline = { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 };
      const sessions = new Set(cdp.events.filter((e) => e.method === 'Target.attachedToTarget').map((e) => String(e.params['sessionId'])));
      await s('Network.emulateNetworkConditions', offline);
      for (const id of sessions) {
        await cdp.send('Network.enable', {}, id).catch(() => undefined);
        await cdp.send('Network.emulateNetworkConditions', offline, id).catch(() => undefined);
      }
    }
    await s('Page.reload', { ignoreCache: false });
    check(server ? 'works offline after the server is gone' : 'works offline (browser switched to offline mode)',await waitFor(`document.querySelector('#view-title')?.textContent === 'Check a message or link'`, 15000));
    check('page is controlled by the service worker', await evaluate<boolean>(`Boolean(navigator.serviceWorker.controller)`));

    // ---- 3. Paste or type to check ---------------------------------------------------
    const t0 = Date.now();
    check('pasted scam text gives a result', await checkText(MESSAGES.parcel));
    const firstCheckMs = Date.now() - t0;
    const scamLevel = await level();
    check('scam text is rated high or critical', scamLevel === 'high' || scamLevel === 'critical', `${scamLevel}; first check right after opening the app took ${firstCheckMs} ms (it waits for the engine to get ready)`);
    check('verdict is icon + words (not colour alone)', await evaluate<boolean>(`${RESULT}.querySelector('.verdict svg') !== null && ${RESULT}.querySelector('.verdict-title').textContent.length > 3`));
    check('top reasons and "what to do" are shown', await evaluate<boolean>(`${RESULT}.querySelectorAll('.why .reason').length >= 2 && ${RESULT}.querySelectorAll('.todo li').length >= 1`));
    check('result is announced to screen readers and gets the focus', (await waitFor(`document.querySelector('#live').textContent.includes('Result')`, 3000)) && (await evaluate<boolean>(`document.activeElement?.id === 'view-title'`)));
    check('the link shows its website prominently', await evaluate<boolean>(`${RESULT}.querySelector('.link-card .domain')?.textContent === 'post-delivery-fee.example'`));
    await screenshot('2-result-high');
    await evaluate(`${RESULT}.querySelector('details.details').open = true`);
    check('details list every finding with its explanation', await evaluate<boolean>(`${RESULT}.querySelectorAll('details .reason-detail').length >= 2`));

    const t1 = Date.now();
    check('ordinary message gives a result', await checkText(MESSAGES.lunch));
    const laterCheckMs = Date.now() - t1;
    check('ordinary message is rated safe (and is not called "guaranteed safe")', (await level()) === 'safe' && (await evaluate<boolean>(`${RESULT}.querySelector('.verdict-sub').textContent.includes('not a guarantee')`)), `second check took ${laterCheckMs} ms`);
    await screenshot('3-result-safe');

    // Paste button: uses the clipboard when the browser allows it, else explains how to paste by hand.
    await goto('check', '#check-paste');
    const clipboardWritten = await evaluate<boolean>(`navigator.clipboard.writeText(${js(MESSAGES.recipe)}).then(() => true, () => false)`);
    await evaluate(`document.querySelector('#check-clear').click(); document.querySelector('#check-paste').click()`);
    const pasted = await waitFor(`document.querySelector('#check-input').value === ${js(MESSAGES.recipe)}`, 3000);
    const fallback = await evaluate<string>(`document.querySelector('#check-status').textContent`);
    check('Paste button fills the box from the clipboard (or explains how to paste by hand)', pasted || fallback.includes('Press and hold'), pasted ? 'clipboard read' : `fallback shown; clipboard write ${clipboardWritten ? 'worked' : 'not allowed'}`);

    // Lazy loading: nothing for scanning has been loaded by checking text.
    check('camera code and QR decoder are not loaded until they are needed', !(await evaluate<boolean>(loaded('chunks/scanner'))) && (await inWorker(loaded('qr-decode'))) === 'false', `decoder loaded in worker: ${await inWorker(loaded('qr-decode'))}`);

    // ---- 4. Share target --------------------------------------------------------------
    const shared = `?title=${encodeURIComponent('Delivery notice')}&text=${encodeURIComponent(MESSAGES.parcel)}&url=${encodeURIComponent(LINKS.lookalike)}`;
    const t2 = Date.now();
    await load(`${appUrl}${shared}`);
    check('share-target address (?title=&text=&url=) is parsed and checked', await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'share'`, 30000), `from opening the app to the result: ${Date.now() - t2} ms`);
    const sharedDomains = await evaluate<string[]>(`[...${RESULT}.querySelectorAll('.link-card')].map((c) => c.dataset.domain)`);
    check('links from the text and the url field are both checked, once each', sharedDomains.length === 2 && sharedDomains.includes('post-delivery-fee.example') && sharedDomains.includes('paypa1.example'), sharedDomains.join(', '));
    check('shared text is removed from the address', await evaluate<boolean>(`location.search === ''`));

    // A real share arrives as a POST that only the service worker can answer (the server is off).
    const postShare = async (fields: Record<string, string>, file?: string): Promise<void> => {
      await s('Page.navigate', { url: 'about:blank' });
      await waitFor(`location.href === 'about:blank'`, 5000);
      await evaluate(`(() => {
        const form = document.createElement('form');
        form.method = 'post'; form.enctype = 'multipart/form-data'; form.action = ${js(`${appUrl}share-target`)};
        for (const [name, value] of Object.entries(${js(fields)})) { const input = document.createElement('input'); input.name = name; input.value = value; form.appendChild(input); }
        if (${js(Boolean(file))}) { const input = document.createElement('input'); input.type = 'file'; input.name = 'image'; input.id = 'shared-file'; form.appendChild(input); }
        document.body.appendChild(form);
      })()`);
      if (file) await setFiles('#shared-file', [file]);
      await evaluate(`document.querySelector('form').submit()`);
      await waitFor(`location.origin === ${js(origin)} && document.readyState === 'complete'`, 15000);
    };
    await postShare({ title: '', text: MESSAGES.bank, url: '' });
    check('shared text (POST, handled by the service worker offline) is checked', await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'share' && ${RESULT}.dataset.kind === 'message'`, 30000), await level());
    check('the address stays clean and the stored share is deleted', await evaluate<boolean>(`location.search === '' && caches.keys().then((keys) => !keys.includes('safetycatch-scam-checker-share-v1'))`));
    await postShare({ title: 'Photo', text: '', url: '' }, files.deviceLink);
    check('shared picture (POST) is scanned for QR codes', await waitFor(`${RESULT} && ${RESULT}.dataset.kind === 'qr' && ${RESULT}.dataset.source === 'share'`, 30000));
    check('the code in the shared picture is a "link a device" code: critical', (await level()) === 'critical' && (await evaluate<boolean>(`${RESULT}.querySelector('.payload').dataset.payload === 'device-link'`)));
    await postShare({ title: '', text: MESSAGES.parcel, url: '' }, files.plainUrl);
    check('a harmless code shared together with a scam text does not hide the scam text', (await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'share'`, 30000)) && (await evaluate<string>(`${RESULT}.dataset.kind`)) === 'message' && (await level()) === 'high');

    // ---- 5. Safe QR scanner: from a picture ----------------------------------------------
    await scanFile(files.deviceLink);
    check('QR picture is decoded by the bundled decoder', await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'picture'`, 30000));
    check('the camera code and the decoder were loaded for the scan (from the offline copy)', (await evaluate<boolean>(loaded('chunks/scanner'))) && (await inWorker(loaded('qr-decode'))) === 'true');
    const doesText = await evaluate<string>(`${RESULT}.querySelector('.payload .does')?.textContent ?? ''`);
    check('device-link code: critical, says what it does', (await level()) === 'critical' && doesText.replace(/[\u2068\u2069]/g, '') === 'Links a new device to your Signal account', doesText);
    check('device-link code: no way to open it from here', await evaluate<boolean>(`${RESULT}.querySelector('[data-action=open]') === null && ${RESULT}.querySelector('.refused') !== null`));
    await screenshot('4-qr-device-link');

    const targetsBefore = ((await cdp.send('Target.getTargets')) as { targetInfos: { type: string }[] }).targetInfos.filter((t) => t.type === 'page').length;
    await scanFile(files.plainUrl);
    check('plain web link code is decoded', await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'picture' && ${RESULT}.querySelector('.payload')?.dataset.payload === 'link'`, 30000));
    check('plain web link code: safe, website shown', (await level()) === 'safe' && (await evaluate<boolean>(`${RESULT}.querySelector('.link-card .domain').textContent === 'example.com'`)));
    await sleep(800);
    const targetsAfter = ((await cdp.send('Target.getTargets')) as { targetInfos: { type: string }[] }).targetInfos.filter((t) => t.type === 'page').length;
    check('nothing is opened automatically after a scan', targetsAfter === targetsBefore && (await evaluate<boolean>(`location.origin === ${js(origin)} && location.hash === '#result'`)));
    await screenshot('5-qr-plain-link');

    // Record instead of navigating, so the test never leaves the app.
    await evaluate(`window.__opened = []; HTMLAnchorElement.prototype.click = function () { window.__opened.push({ href: this.href, target: this.target, rel: this.rel }); }`);
    await evaluate(`${RESULT}.querySelector('[data-action=open]').click()`);
    const opened = await evaluate<{ href: string; target: string; rel: string }[]>(`window.__opened`);
    check('a safe link opens only after an explicit tap, in a new tab without referrer', opened.length === 1 && opened[0]?.href === 'https://example.com/menu' && opened[0].target === '_blank' && opened[0].rel === 'noopener noreferrer', JSON.stringify(opened));

    await scanFile(files.twoCodes);
    check('picture with two codes: the riskiest is shown and the count is mentioned', (await waitFor(`${RESULT} && ${RESULT}.querySelector('.payload')?.dataset.payload === 'payment'`, 30000)) && (await level()) === 'high' && (await evaluate<boolean>(`${RESULT}.textContent.includes('2 QR codes')`)));
    check('payment code names who gets paid', await evaluate<boolean>(`${RESULT}.querySelector('.payload .does').textContent.includes('Refund Desk')`));
    check('risky payment code can only be opened through the deliberate step', await evaluate<boolean>(`${RESULT}.querySelector('.payload [data-action=open]')?.dataset.friction === 'deliberate'`));

    await scanFile(files.noCode);
    check('picture without a code: clear message, no result', await waitFor(`document.querySelector('#scan-status')?.textContent.includes('No QR code was found')`, 30000));
    await scanFile(files.textShot);
    await waitFor(`!document.querySelector('#scan-read').closest('.read-text').hidden`, 30000);
    await evaluate(`document.querySelector('#scan-read').click()`);
    check('reading a screenshot works offline after the first use', await waitFor(`${RESULT} && ${RESULT}.dataset.kind === 'message' && ${RESULT}.dataset.source === 'picture'`, 150000), await evaluate<string>(`document.querySelector('#scan-status')?.textContent ?? ''`));
    await scanFile(files.noCode);
    await waitFor(`!document.querySelector('#scan-read').closest('.read-text').hidden`, 30000);
    await evaluate(`document.querySelector('#scan-read').click()`);
    check('a picture without text: clear message, no result', await waitFor(`document.querySelector('#scan-status')?.textContent.includes('No readable text')`, 150000), await evaluate<string>(`document.querySelector('#scan-status')?.textContent ?? ''`));
    await scanFile(files.notPicture);
    check('a file that is not a picture: clear message', await waitFor(`document.querySelector('#scan-status')?.textContent.includes('could not be opened')`, 15000));

    // ---- 6. Safe QR scanner: camera (Chrome's fake camera plays a file) -----------------------
    await goto('scan', '#scan-start');
    check('camera use is explained before it is asked for', await evaluate<boolean>(`document.querySelector('#scan-why').textContent.includes('only used to read the code') && document.querySelector('.camera').hidden`));
    await screenshot('5a-scan');
    await evaluate(`document.querySelector('#scan-start').click()`);
    const cameraWorked = await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'camera'`, 30000);
    const cameraStatus = cameraWorked ? '' : await evaluate<string>(`document.querySelector('#scan-status')?.textContent ?? ''`);
    check('camera preview is scanned and the code is classified', cameraWorked, cameraStatus);
    if (cameraWorked) {
      const cameraDoes = await evaluate<string>(`${RESULT}.querySelector('.payload .does')?.textContent ?? ''`);
      check('camera: WhatsApp "link a device" code is critical', (await level()) === 'critical' && cameraDoes.includes('WhatsApp'), cameraDoes);
      await screenshot('6-camera-result');
    }

    // ---- 6b. Browsers with their own detector (Chrome on Android) ------------------------------------
    // A real built-in detector cannot be tested on this computer. A stand-in that "reads" a fixed
    // code exercises the app's path for such browsers: classify what the detector read, and never
    // load the bundled decoder.
    await evaluate(`localStorage.setItem('smoke-native', ${js(QR.telegram)})`);
    await s('Page.reload', { ignoreCache: false });
    await waitFor(`document.querySelector('#view-title') && typeof BarcodeDetector === 'function'`, 15000);
    await scanFile(files.noCode);
    const nativePicture = await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'picture' && ${RESULT}.querySelector('.payload')?.dataset.payload === 'device-link'`, 30000);
    check('with a (stand-in) built-in detector, a picture is classified from what the detector read', nativePicture && (await evaluate<boolean>(`${RESULT}.querySelector('.payload .does').textContent.includes('Telegram')`)));
    await goto('scan', '#scan-start');
    await evaluate(`document.querySelector('#scan-start').click()`);
    check('with a (stand-in) built-in detector, the camera path works too', await waitFor(`${RESULT} && ${RESULT}.dataset.source === 'camera' && ${RESULT}.dataset.level === 'critical'`, 30000));
    check('with a built-in detector the bundled decoder is never loaded', (await inWorker(loaded('qr-decode'))) === 'false');
    await evaluate(`localStorage.removeItem('smoke-native')`);
    await s('Page.reload', { ignoreCache: false });
    await waitFor(`document.querySelector('#view-title') && typeof BarcodeDetector === 'undefined'`, 15000);

    // ---- 7. Friction before opening something risky ------------------------------------------------
    check('look-alike link gives a result', await checkText(LINKS.lookalike));
    check('look-alike link is high risk', (await level()) === 'high');
    await evaluate(`window.__opened = []; ${RESULT}.querySelector('[data-action=open]').click()`);
    check('risky link: a warning dialog opens instead of the link', (await waitFor(`document.querySelector('dialog.open-dialog')?.open`, 3000)) && (await evaluate<boolean>(`window.__opened.length === 0`)));
    const D = `document.querySelector('dialog.open-dialog')`;
    check('"Open anyway" is locked and the safe choice has the focus', await evaluate<boolean>(`${D}.querySelector('[data-action=open-confirm]').disabled && document.activeElement?.dataset.action === 'open-cancel'`));
    await screenshot('7-friction-dialog');
    await evaluate(`${D}.querySelector('[data-action=open-confirm]').click(); ${D}.querySelector('#open-understand').click()`);
    await sleep(1500);
    check('ticking the box is not enough: there is a wait', await evaluate<boolean>(`${D}.querySelector('[data-action=open-confirm]').disabled && window.__opened.length === 0 && ${D}.querySelector('.wait').textContent.length > 0`));
    check('after the wait the link can be opened deliberately', await waitFor(`!${D}.querySelector('[data-action=open-confirm]').disabled`, 8000));
    await evaluate(`${D}.querySelector('[data-action=open-cancel]').click()`);
    check('"Go back" closes the dialog and opens nothing', (await waitFor(`!document.querySelector('dialog.open-dialog')`, 3000)) && (await evaluate<boolean>(`window.__opened.length === 0`)));

    // ---- 8. Languages and right-to-left ----------------------------------------------------------------
    const pickLanguage = async (code: string): Promise<void> => {
      await goto('more', '#language');
      await evaluate(`(() => { const sel = document.querySelector('#language'); sel.value = ${js(code)}; sel.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await waitFor(`document.documentElement.lang === ${js(code || 'en')}`, 5000);
    };
    const navText = (): Promise<string> => evaluate<string>(`document.querySelector('#nav').textContent`);
    const english = await navText();
    const seen: string[] = [];
    for (const code of ['es', 'fr', 'pt', 'hi', 'id']) {
      await pickLanguage(code);
      const text = await navText();
      if (text !== english && (await evaluate<string>(`document.documentElement.dir`)) === 'ltr') seen.push(code);
    }
    check('interface is translated (es, fr, pt, hi, id)', seen.length === 5, seen.join(', '));
    for (const code of ['ar', 'ur']) {
      await pickLanguage(code);
      const ok = (await evaluate<string>(`document.documentElement.dir`)) === 'rtl' && (await navText()) !== english;
      check(`right-to-left layout for ${code}`, ok && (await evaluate<boolean>(`getComputedStyle(document.querySelector('main')).direction === 'rtl'`)));
    }
    await evaluate(`location.hash = 'result'`);
    await waitFor(`${RESULT}`, 5000);
    check('the result on screen is redone in the chosen language, links stay left-to-right', await evaluate<boolean>(`${RESULT}.querySelector('.verdict-title').textContent !== 'High risk' && getComputedStyle(${RESULT}.querySelector('.link-card .domain')).direction === 'ltr'`));
    await screenshot('8-result-urdu');
    await pickLanguage('');
    check('language can be set back to follow the device', (await navText()) === english);

    // ---- 9. Small screens -----------------------------------------------------------------------------------
    await phone(320, 568);
    const overflow = async (): Promise<boolean> => evaluate<boolean>(`document.documentElement.scrollWidth <= window.innerWidth`);
    const noOverflow: string[] = [];
    await checkText(`${MESSAGES.bank} https://example.com/${'very-long-path-segment-'.repeat(12)}?token=${'a'.repeat(160)}`);
    if (await overflow()) noOverflow.push('result');
    await screenshot('9-320px-result');
    for (const [route, ready] of [['check', '#check-input'], ['scan', '#scan-start'], ['more', '#language'], ['call', '#call-flags']] as const) {
      await goto(route, ready);
      if (await overflow()) noOverflow.push(route);
    }
    check('no sideways scrolling at 320 px on any screen (long links wrap)', noOverflow.length === 5, noOverflow.join(', '));
    check('suspicious-call guide: opened from the first screen, lists what to listen for and what to do', await (async () => {
      await goto('check', '#check-call');
      await evaluate(`document.querySelector('#check-call').click()`);
      await waitFor(`document.querySelector('#call-flags')`, 5000);
      return evaluate<boolean>(`location.hash === '#call' && document.querySelectorAll('#call-flags li').length === 7 && document.querySelectorAll('#call-steps li').length === 4 && document.querySelector('a.tab[aria-current]')?.dataset.route === 'check'`);
    })());
    const small = await evaluate<string[]>(`[...document.querySelectorAll('button.button, a.tab, select.input')].filter((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().height < 44).map((e) => e.id || e.textContent.trim().slice(0, 20))`);
    check('touch targets are at least 44 px tall', small.length === 0, small.join(', '));
    await phone(412, 915);

    // ---- 10. Optional history ----------------------------------------------------------------------------------------
    await goto('more', '#history-toggle');
    check('history is off by default and nothing was stored by the checks above', await evaluate<boolean>(`!document.querySelector('#history-toggle').checked && localStorage.getItem('safetycatch-scam-checker.history.v1') === null`));
    await evaluate(`document.querySelector('#history-toggle').click()`);
    await checkText(MESSAGES.parcel);
    await goto('more', '#history-list');
    const stored = await evaluate<string>(`localStorage.getItem('safetycatch-scam-checker.history.v1') ?? ''`);
    check('with history on, a check is listed and only the minimum is stored', (await evaluate<number>(`document.querySelectorAll('#history-list li').length`)) === 1 && stored.includes('post-delivery-fee.example') && !stored.includes('parcel') && !stored.includes('/pay'), stored.slice(0, 120));
    await screenshot('10-more');
    await evaluate(`document.querySelector('#history-clear').click()`);
    check('"Clear the history" empties the list and the storage', (await waitFor(`document.querySelector('#history-empty')`, 3000)) && (await evaluate<boolean>(`localStorage.getItem('safetycatch-scam-checker.history.v1') === null`)));
    await evaluate(`document.querySelector('#history-toggle').click()`);

    // ---- 11. Console hygiene (before the deliberate CSP probes below) ------------------------------------------
    const problems = errorsSoFar();
    check('no errors, warnings or exceptions in the console', problems.length === 0, problems[0]?.slice(0, 300) ?? '');

    // ---- 12. Privacy: the Content Security Policy blocks every outbound request -----------------------------------
    await goto('check', '#check-input');
    const probe = await evaluate<{ fetchBlocked: boolean; sameOriginBlocked: boolean; imageBlocked: boolean; violations: string[]; trustedTypes: boolean; inlineScript: boolean }>(`(async () => {
      const violations = [];
      document.addEventListener('securitypolicyviolation', (e) => violations.push(e.violatedDirective));
      const fetchBlocked = await fetch('https://example.com/collect?x=1').then(() => false, () => true);
      const sameOriginBlocked = await fetch('./index.html').then(() => false, () => true);
      const imageBlocked = await new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(false); i.onerror = () => resolve(true); i.src = 'https://example.com/pixel.png'; });
      let trustedTypes = true;
      try { document.createElement('div').innerHTML = '<b>x</b>'; trustedTypes = false; } catch (e) { trustedTypes = true; }
      window.__inline = false;
      for (const fill of [(s) => { s.textContent = 'window.__inline = true'; }, (s) => { s.appendChild(document.createTextNode('window.__inline = true')); }]) {
        try { const script = document.createElement('script'); fill(script); document.body.appendChild(script); } catch (e) { /* refused by Trusted Types */ }
      }
      await new Promise((r) => setTimeout(r, 200));
      return { fetchBlocked, sameOriginBlocked, imageBlocked, violations, trustedTypes, inlineScript: window.__inline };
    })()`);
    check('CSP blocks outbound requests from the page (fetch and images)', probe.fetchBlocked && probe.imageBlocked && probe.violations.some((v) => v.startsWith('connect-src')) && probe.violations.some((v) => v.startsWith('img-src')), JSON.stringify(probe));
    check('the page cannot make any network request from script, not even to its own server', probe.sameOriginBlocked);
    check('CSP blocks inline scripts and (Trusted Types) HTML injection', !probe.inlineScript && probe.trustedTypes);
    // A request that the CSP refused is still announced by the browser, followed by "blocked". Those never left.
    const blocked = new Set(cdp.events.filter((e) => e.method === 'Network.loadingFailed' && e.params['blockedReason'] !== undefined).map((e) => String(e.params['requestId'])));
    const requests = cdp.events.filter((e) => e.method === 'Network.requestWillBeSent' && !blocked.has(String(e.params['requestId']))).map((e) => String((e.params['request'] as Json)['url']));
    const foreign = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('about:') && !u.startsWith('data:') && !u.startsWith('blob:'));
    check('the refused probes are reported as blocked by the browser, not sent', blocked.size >= 1, `${blocked.size} blocked`);
    check('no request left the app during the whole run', foreign.length === 0, foreign.slice(0, 3).join(', '));

    // The background worker has no network functions at all.
    const networkFunctions = await inWorker(`[typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts].join(',')`);
    check('background worker has no network functions', networkFunctions === 'undefined,undefined,undefined,undefined', networkFunctions);
  } finally {
    cdp.close();
    const left = await browser.close();
    if (left.length > 0) console.error(`Cleanup problem: ${left.join('; ')}`);
    if (server && !serverClosed) await server.close();
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} smoke checks passed (${browser.name}).`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((e: unknown) => {
  console.error(e);
  process.exitCode = 1;
});
