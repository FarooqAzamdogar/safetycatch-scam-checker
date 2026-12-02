// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// App start-up, navigation between the three screens, and the glue between
// the screens, the background checker, storage and the service worker.
//
// The page itself stays small: the detection engine and the QR decoder run in
// a background worker (src/app/worker.ts), and each language's strings are
// loaded only when that language is used.

import type { CheckSource } from '../lib/check.ts';
import { addEntry, entryFor, type HistoryEntry } from '../lib/history.ts';
import { type Catalog, dirOf, en, makeTranslator, type MessageKey, pickLocale, type Translator } from '../lib/i18n/index.ts';
import { hasEnoughText } from '../lib/ocr-plan.ts';
import { severityRank } from '../lib/open-policy.ts';
import { combineShare, parseLaunch, readStashMeta, type SharedFields } from '../lib/share.ts';
import { SHARE_CACHE, SHARE_META_KEY, shareFileKey } from '../lib/sw-logic.ts';
import { APP_NAME, VERSION } from '../version.ts';
import { type Answer, Checker, scriptUrl } from './checker.ts';
import { clear, h, svgIcon } from './dom.ts';
import { loadCatalog } from './locales.ts';
import { clearHistory, loadHistory, loadSettings, saveHistory, saveSettings } from './storage.ts';
import { renderCall } from './views/call.ts';
import { renderCheck } from './views/check.ts';
import { renderMore } from './views/more.ts';
import { renderResult } from './views/result.ts';
import { renderScan } from './views/scan.ts';

declare const __ENGINE_VERSION__: string;

type Route = 'check' | 'scan' | 'more' | 'result' | 'call';
type Redo = { kind: 'text'; input: string; source: CheckSource } | { kind: 'codes'; inputs: string[]; source: CheckSource };
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

const main = document.getElementById('main') as HTMLElement;
const nav = document.getElementById('nav') as HTMLElement;
const live = document.getElementById('live') as HTMLElement;
const toast = document.getElementById('toast') as HTMLElement;

const settings = loadSettings();
const checker = new Checker();
let locale = 'en';
let catalog: Catalog = en;
let t: Translator = makeTranslator(en);
let draft = '';
let answer: Answer | null = null;
let redo: Redo | null = null;
let notice: { route: 'check' | 'scan'; key: MessageKey } | null = null;
let entries: HistoryEntry[] = settings.history ? loadHistory() : [];
let dispose: (() => void) | null = null;
let autoStartCamera = false;
/** A shared picture without a QR code, waiting on the scan screen to have its text read. */
let pendingPicture: Blob | null = null;
/** The result on screen is for text that the app read from a picture (it may hold reading mistakes). */
let readFromPicture = false;
let installPrompt: InstallPromptEvent | null = null;
let offlineReady = false;
let waitingWorker: ServiceWorker | null = null;
let reloading = false;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function browserLanguages(): readonly string[] {
  return Array.isArray(navigator.languages) && navigator.languages.length > 0 ? navigator.languages : [navigator.language];
}

function routeOf(hash: string): Route {
  const name = hash.replace(/^#\/?/, '');
  return name === 'scan' || name === 'more' || name === 'result' || name === 'call' ? name : 'check';
}

function go(route: Route): void {
  if (routeOf(location.hash) === route) render();
  else location.hash = route;
}

/** Tell screen-reader users something and show it briefly on screen. */
function announce(text: string, show = true): void {
  live.textContent = '';
  // A new text node after a pause is announced even when the words repeat.
  setTimeout(() => {
    live.textContent = text;
  }, 60);
  if (!show) return;
  toast.textContent = text;
  toast.hidden = false;
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 4000);
}

function renderNav(active: Route): void {
  const shown: Route = active === 'result' ? (answer?.result?.kind === 'qr' ? 'scan' : 'check') : active === 'call' ? 'check' : active;
  const item = (route: Route, label: MessageKey, icon: 'message' | 'qr' | 'more'): HTMLElement => {
    const link = h('a', { class: 'tab', attrs: { href: `#${route}`, 'data-route': route } }, svgIcon(icon), h('span', { text: t(label) }));
    if (route === shown) link.setAttribute('aria-current', 'page');
    return link;
  };
  clear(nav);
  nav.setAttribute('aria-label', t('nav.label'));
  nav.append(item('check', 'nav.check', 'message'), item('scan', 'nav.scan', 'qr'), item('more', 'nav.more', 'more'));
}

function renderShell(): void {
  const skip = document.getElementById('skip');
  if (skip) skip.textContent = t('app.skip');
  const tagline = document.getElementById('tagline');
  if (tagline) tagline.textContent = t('app.tagline');
}

function isInstalled(): boolean {
  return globalThis.matchMedia?.('(display-mode: standalone)').matches === true || (navigator as { standalone?: boolean }).standalone === true;
}

function render(moveFocus = true): void {
  dispose?.();
  dispose = null;
  let route = routeOf(location.hash);
  if (route === 'result' && !answer?.result) {
    // Nothing to show (for example after a reload): go back to the start.
    history.replaceState(null, '', '#check');
    route = 'check';
  }
  if (notice && notice.route !== route) notice = null;
  if (route !== 'scan') pendingPicture = null;
  const note = notice ? t(notice.key) : null;
  clear(main);
  main.setAttribute('data-route', route);

  if (route === 'result' && answer?.result) {
    const shown = answer.result;
    main.append(
      renderResult(shown, {
        t,
        count: answer.count,
        fromPicture: readFromPicture,
        announce,
        onAgain: () => {
          if (shown.kind === 'qr') autoStartCamera = shown.source === 'camera';
          else if (!readFromPicture) draft = ''; // text read from a picture stays in the box, to be corrected
          go(shown.kind === 'qr' ? 'scan' : 'check');
        },
      }),
    );
  } else if (route === 'scan') {
    const view = renderScan({
      t,
      checker,
      notice: note,
      autoStart: autoStartCamera,
      pending: pendingPicture,
      readText: (file, onStage) => readPicture(file, pendingPicture === file ? 'share' : 'picture', onStage),
      onResult: (found) => showAnswer(found, found.result ? { kind: 'codes', inputs: [found.result.input], source: found.result.source } : null),
    });
    autoStartCamera = false;
    dispose = view.dispose;
    main.append(view.element);
  } else if (route === 'call') {
    main.append(renderCall({ t, onBack: () => go('check') }));
  } else if (route === 'more') {
    main.append(
      renderMore({
        t,
        locale,
        localeChoice: settings.locale,
        onLocale: (choice) => void changeLocale(choice),
        historyOn: settings.history,
        history: entries,
        onHistoryToggle: (on) => {
          settings.history = on;
          saveSettings(settings);
          if (!on) {
            // Turning the history off also deletes what was kept.
            entries = [];
            clearHistory();
          }
          render(false);
        },
        onHistoryClear: () => {
          entries = [];
          clearHistory();
          render(false);
          announce(t('more.historyCleared'));
        },
        canInstall: installPrompt !== null,
        onInstall: () => {
          const prompt = installPrompt;
          installPrompt = null;
          void prompt?.prompt().then(() => render(false));
        },
        installed: isInstalled(),
        offlineReady,
        updateReady: waitingWorker !== null,
        onUpdate: () => {
          reloading = true;
          waitingWorker?.postMessage({ type: 'skip-waiting' });
        },
        version: VERSION,
        engineVersion: __ENGINE_VERSION__,
      }),
    );
  } else {
    main.append(
      renderCheck({
        t,
        draft,
        notice: note,
        onDraft: (text) => {
          draft = text;
        },
        onCheck: (text) => runText(text, 'paste'),
        onScan: () => go('scan'),
        onCall: () => go('call'),
      }),
    );
  }
  renderNav(route);
  if (moveFocus) {
    globalThis.scrollTo(0, 0);
    document.getElementById('view-title')?.focus({ preventScroll: true });
  }
}

/** Show a result, remember it in the history if that is switched on, and announce it. */
function showAnswer(found: Answer, again: Redo | null, fromPicture = false): void {
  if (!found.result) return;
  readFromPicture = fromPicture;
  answer = found;
  redo = again;
  notice = null;
  if (settings.history) {
    entries = addEntry(entries, entryFor(found.result, Date.now()));
    saveHistory(entries);
  }
  go('result');
  announce(t('result.announce', { verdict: t(`level.${found.result.display}`) }), false);
}

function fail(route: 'check' | 'scan', key: MessageKey): void {
  notice = { route, key };
  go(route);
}

async function runText(input: string, source: CheckSource): Promise<void> {
  try {
    const found = await checker.checkText(input, source);
    if (found.result) showAnswer(found, { kind: 'text', input, source });
    else fail('check', source === 'share' ? 'check.sharedEmpty' : 'check.empty');
  } catch {
    // Fail safe: no verdict at all is better than a wrong "safe".
    fail('check', 'check.loadFailed');
  }
}

const OCR_PROBLEM = {
  unsupported: 'scan.textUnsupported',
  download: 'scan.textDownloadFailed',
  'bad-image': 'scan.badImage',
  failed: 'scan.textFailed',
} as const satisfies Record<string, MessageKey>;

/**
 * Read the text in a picture on this device and check it like a pasted
 * message. Returns null when the result is being shown, or the message that
 * says why there is none.
 */
async function readPicture(file: Blob, source: CheckSource, onStage: (stage: 'prepare' | 'read', fraction: number) => void): Promise<MessageKey | null> {
  let text: string;
  try {
    const { readPictureText } = await import('./ocr.ts');
    const outcome = await readPictureText(file, locale, onStage);
    if (!outcome.ok) return OCR_PROBLEM[outcome.problem];
    text = outcome.text;
  } catch {
    return 'scan.loadFailed';
  }
  if (!hasEnoughText(text)) return 'scan.textNone';
  try {
    const found = await checker.checkText(text, source);
    if (!found.result) return 'scan.textNone';
    // The text that was read goes into the box on the first screen, so the person can see and correct it.
    draft = text;
    showAnswer(found, { kind: 'text', input: text, source }, true);
    return null;
  } catch {
    // Fail safe: no verdict at all is better than a wrong "safe".
    return 'check.loadFailed';
  }
}

async function applyLocale(): Promise<void> {
  locale = pickLocale(browserLanguages(), settings.locale);
  catalog = await loadCatalog(locale);
  t = makeTranslator(catalog);
  document.documentElement.lang = locale;
  document.documentElement.dir = dirOf(locale);
  checker.setLocale(locale, catalog);
  renderShell();
}

async function changeLocale(choice: string | null): Promise<void> {
  settings.locale = choice;
  saveSettings(settings);
  await applyLocale();
  // Redo the result on screen so that its findings are in the new language too.
  if (answer?.result && redo) {
    try {
      const again = redo.kind === 'text' ? await checker.checkText(redo.input, redo.source) : await checker.checkCodes(redo.inputs, redo.source);
      if (again.result) answer = { result: again.result, count: answer.count };
    } catch {
      /* keep the result in the old language */
    }
  }
  render(false);
  document.getElementById('language')?.focus();
}

/** Read what the service worker stored for a share, then delete it. */
async function readStash(): Promise<{ fields: SharedFields; files: Blob[] } | null> {
  if (!('caches' in globalThis)) return null;
  try {
    const base = new URL('./', location.href).href;
    const stash = await caches.open(SHARE_CACHE);
    const stored = await stash.match(new URL(SHARE_META_KEY, base).href);
    const meta = stored ? readStashMeta(await stored.json(), Date.now()) : null;
    if (!meta) return null;
    const files: Blob[] = [];
    for (let i = 0; i < meta.files; i++) {
      const file = await stash.match(new URL(shareFileKey(i), base).href);
      if (file) files.push(await file.blob());
    }
    return { fields: meta.fields, files };
  } catch {
    return null;
  } finally {
    await forgetStash();
  }
}

async function forgetStash(): Promise<void> {
  try {
    if ('caches' in globalThis) await caches.delete(SHARE_CACHE);
  } catch {
    /* nothing to delete */
  }
}

/** Handle "Share -> SafetyCatch" (and links that carry text to check). Returns true when a check was started. */
async function handleLaunch(): Promise<boolean> {
  const launch = parseLaunch(location.search);
  if (launch.kind === 'none') return false;
  // Take the shared text out of the address at once: it must not stay in the
  // browser history or be checked again by surprise after a reload.
  history.replaceState(null, '', `${location.pathname}#check`);
  if (launch.kind === 'error') {
    notice = { route: 'check', key: 'check.shareError' };
    return false;
  }
  let fields: SharedFields;
  let files: Blob[] = [];
  if (launch.kind === 'query') fields = launch.fields;
  else {
    const stash = await readStash();
    if (!stash) {
      notice = { route: 'check', key: 'check.sharedEmpty' };
      return false;
    }
    fields = stash.fields;
    files = stash.files;
  }
  const text = combineShare(fields);
  draft = text;
  notice = { route: 'check', key: 'check.working' };
  render();
  // Shared pictures are searched for QR codes first.
  let code: Answer | null = null;
  for (const file of files) {
    try {
      const { scanPicture } = await import('./scanner.ts');
      const found = await scanPicture(file, checker, 'share');
      if (found.result) {
        code = found;
        break;
      }
    } catch {
      fail('scan', 'scan.loadFailed');
      return true;
    }
  }
  if (code?.result) {
    // A picture AND text were shared: show whichever is more worrying, so that
    // a harmless code cannot hide a scam text (or the other way round).
    let words: Answer | null = null;
    if (text.trim() !== '') words = await checker.checkText(text, 'share').catch(() => null);
    if (words?.result && severityRank(words.result.display) > severityRank(code.result.display)) showAnswer(words, { kind: 'text', input: text, source: 'share' });
    else showAnswer(code, { kind: 'codes', inputs: [code.result.input], source: 'share' });
  } else if (text.trim() !== '') await runText(text, 'share');
  else if (files.length > 0) {
    // No code: the picture may be a screenshot of a message. Offer to read its text.
    pendingPicture = files[0] ?? null;
    fail('scan', 'scan.noCodeShared');
  }
  else fail('check', 'check.sharedEmpty');
  return true;
}

async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register(scriptUrl('./sw.js'), { scope: './' });
    const noteUpdate = (): void => {
      // A new version is installed and waiting; offer it instead of forcing a reload.
      if (registration.waiting && navigator.serviceWorker.controller) {
        waitingWorker = registration.waiting;
        if (routeOf(location.hash) === 'more') render(false);
      }
    };
    noteUpdate();
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed') noteUpdate();
      });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) location.reload();
    });
    await navigator.serviceWorker.ready;
    offlineReady = true;
    document.documentElement.setAttribute('data-offline-ready', 'true');
    if (routeOf(location.hash) === 'more') render(false);
  } catch {
    /* without a service worker the app still works while online */
  }
}

/**
 * Run something once the first screen is really on the glass: when the browser
 * reports its first paint, or after a short wait where it does not report one
 * (an old browser, or a tab opened in the background).
 */
function afterFirstPaint(run: () => void): void {
  let done = false;
  const go = (): void => {
    if (done) return;
    done = true;
    run();
  };
  try {
    new PerformanceObserver((list, observer) => {
      if (list.getEntriesByName('first-contentful-paint').length === 0) return;
      observer.disconnect();
      go();
    }).observe({ type: 'paint', buffered: true });
  } catch {
    /* paint timing is not available here: the timer below does it */
  }
  setTimeout(go, 1500);
}

async function boot(): Promise<void> {
  // Never run inside a frame of another page: that page could cover the screen
  // and trick someone into tapping "Open". Hosts that support headers also send
  // frame-ancestors 'none'; this check covers hosts that cannot (GitHub Pages).
  if (globalThis.top !== globalThis.self) {
    const code = pickLocale(browserLanguages(), settings.locale);
    document.documentElement.lang = code;
    document.documentElement.dir = dirOf(code);
    main.textContent = makeTranslator(await loadCatalog(code))('app.framed');
    return;
  }
  void registerServiceWorker();
  await applyLocale();
  globalThis.addEventListener('hashchange', () => render());
  globalThis.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as InstallPromptEvent;
    if (routeOf(location.hash) === 'more') render(false);
  });
  document.getElementById('skip')?.addEventListener('click', (event) => {
    event.preventDefault();
    document.getElementById('view-title')?.focus();
  });
  document.title = APP_NAME;
  if (!(await handleLaunch())) {
    void forgetStash();
    render(false);
  }
  // Prepare the engine in the background while the person is still reading the
  // screen, but only after the first screen has been painted: the engine is
  // about 170 kB (compressed) of script, several times the page itself, and on
  // a cheap phone loading it competes with drawing the first screen. After a
  // share the engine is already starting for the shared item, and this is
  // queued behind that check, so the shared item is never kept waiting.
  afterFirstPaint(() => checker.warm());
}

void boot();
