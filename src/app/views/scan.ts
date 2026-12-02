// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// "Scan a QR code safely": explains why the camera is needed BEFORE asking for
// it, shows the camera preview, and offers "scan from a picture". A decoded
// code is classified and shown as a result. Nothing is ever opened from here.
// A picture without a code (a screenshot of a message) can have its text read.

import type { MessageKey, Translator } from '../../lib/i18n/index.ts';
import type { Answer, Checker } from '../checker.ts';
import { button, h } from '../dom.ts';
import type { Camera, CameraProblem } from '../scanner.ts';

/** The camera and picture code is loaded when it is first used, not at start-up. */
const loadScanner = (): Promise<typeof import('../scanner.ts')> => import('../scanner.ts');

export interface ScanContext {
  t: Translator;
  checker: Checker;
  /** Show the result of a scanned code. */
  onResult: (answer: Answer) => void;
  /** A message to show above the controls (for example "No QR code was found"). */
  notice: string | null;
  /** Start the camera at once. Only set when the person just tapped "Scan another code". */
  autoStart: boolean;
  /** A picture without a QR code that is waiting to have its text read (a shared screenshot). */
  pending: Blob | null;
  /**
   * Read the text in a picture and check it. Resolves to null when the result
   * is being shown, or to the message that says why there is none.
   */
  readText: (file: Blob, onStage: (stage: 'prepare' | 'read', fraction: number) => void) => Promise<MessageKey | null>;
}

/** A rendered screen plus a way to release what it holds (the camera). */
export interface View {
  element: HTMLElement;
  dispose: () => void;
}

const PROBLEM_KEY: Readonly<Record<CameraProblem, MessageKey>> = {
  insecure: 'scan.insecure',
  'no-camera': 'scan.noCamera',
  denied: 'scan.denied',
  error: 'scan.cameraError',
};

export function renderScan(ctx: ScanContext): View {
  const { t } = ctx;
  let camera: Camera | null = null;
  let lightOn = false;
  let disposed = false;

  const status = h('p', { class: 'form-status', id: 'scan-status', attrs: { role: 'status', 'aria-live': 'polite' } });
  const video = h('video', { class: 'camera-video', attrs: { playsinline: true, muted: true, 'aria-label': t('scan.videoLabel') } });
  const light = button(t('scan.torchOn'), 'secondary', () => {
    if (!camera) return;
    void camera.setLight(!lightOn).then((on) => {
      lightOn = on;
      light.lastElementChild!.textContent = t(on ? 'scan.torchOff' : 'scan.torchOn');
      light.setAttribute('aria-pressed', String(on));
    });
  }, 'light', { id: 'scan-light', 'aria-pressed': 'false', hidden: true });
  const stopButton = button(t('scan.stop'), 'secondary', () => stopCamera(), 'stop', { id: 'scan-stop' });
  const cameraBox = h(
    'div',
    { class: 'camera', attrs: { hidden: true } },
    h('div', { class: 'camera-frame' }, video, h('div', { class: 'camera-target', attrs: { 'aria-hidden': 'true' } })),
    h('p', { class: 'camera-hint', text: `${t('scan.point')} ${t('scan.tips')}` }),
    h('div', { class: 'row' }, light, stopButton),
  );

  const start = button(t('scan.start'), 'primary large', () => void beginCamera(), 'camera', { id: 'scan-start' });
  const why = h('p', { class: 'privacy', id: 'scan-why', text: t('scan.cameraWhy') });

  function stopCamera(): void {
    camera?.stop();
    camera = null;
    lightOn = false;
    cameraBox.hidden = true;
    start.hidden = false;
    why.hidden = false;
    light.hidden = true;
  }

  async function beginCamera(): Promise<void> {
    if (camera) return;
    start.disabled = true;
    status.textContent = t('scan.starting');
    cameraBox.hidden = false;
    let scanner: Awaited<ReturnType<typeof loadScanner>> | null = null;
    try {
      scanner = await loadScanner();
      const started = await scanner.startCamera(
        video,
        ctx.checker,
        (answer) => {
          camera = null;
          if ('vibrate' in navigator) navigator.vibrate(60);
          ctx.onResult(answer);
        },
        () => {
          stopCamera();
          status.textContent = t('scan.loadFailed');
        },
      );
      if (disposed) {
        started.stop(); // the person left the screen while the camera was starting
        return;
      }
      camera = started;
      status.textContent = '';
      start.hidden = true;
      why.hidden = true;
      light.hidden = !started.hasLight;
      stopButton.focus();
    } catch (e) {
      cameraBox.hidden = true;
      if (scanner === null) status.textContent = t('scan.loadFailed');
      else status.textContent = t(PROBLEM_KEY[e instanceof scanner.CameraError ? e.problem : 'error']);
    } finally {
      start.disabled = false;
    }
  }

  // A picture without a code: offer to read its text (a screenshot of a message).
  let unread: Blob | null = ctx.pending;
  const readHint = h('p', { class: 'hint', id: 'scan-read-hint', text: t('scan.readTextHint') });
  const read = button(t('scan.readText'), 'primary large', () => {
    const picture = unread;
    if (!picture) return;
    read.disabled = true;
    pick.disabled = true;
    status.textContent = t('scan.textPreparing');
    void ctx
      .readText(picture, (stage, fraction) => {
        if (!disposed) status.textContent = stage === 'prepare' ? t('scan.textPreparing') : t('scan.textReading', { percent: Math.round(fraction * 100) });
      })
      .then((problem) => {
        if (disposed || problem === null) return;
        status.textContent = t(problem);
        read.disabled = false;
        pick.disabled = false;
      });
  }, 'message', { id: 'scan-read' });
  const readBox = h('div', { class: 'read-text', attrs: { hidden: unread === null } }, read, readHint);
  const offerText = (picture: Blob | null): void => {
    unread = picture;
    readBox.hidden = picture === null;
  };

  // Scan from a picture: a normal file picker; the picture never leaves the page.
  const file = h('input', { id: 'scan-file', class: 'visually-hidden', attrs: { type: 'file', accept: 'image/*', tabindex: '-1', 'aria-hidden': 'true' } });
  const pick = button(t('scan.fromPicture'), 'secondary large', () => file.click(), 'picture', { id: 'scan-pick' });
  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    stopCamera();
    offerText(null);
    pick.disabled = true;
    status.textContent = t('scan.reading');
    void loadScanner()
      .then((scanner) => scanner.scanPicture(chosen, ctx.checker, 'picture'))
      .then((answer) => {
        if (disposed) return;
        if (answer.result) ctx.onResult(answer);
        else {
          status.textContent = t(answer.unreadable ? 'scan.badImage' : 'scan.noCode');
          if (!answer.unreadable) offerText(chosen);
        }
      })
      .catch(() => {
        if (!disposed) status.textContent = t('scan.loadFailed');
      })
      .finally(() => {
        pick.disabled = false;
      });
  });

  // Never keep the camera running in the background.
  const onHidden = (): void => {
    if (document.visibilityState === 'hidden') stopCamera();
  };
  document.addEventListener('visibilitychange', onHidden);

  const element = h(
    'section',
    { class: 'view scan' },
    h('h1', { id: 'view-title', attrs: { tabindex: '-1' }, text: t('scan.title') }),
    h('p', { class: 'intro', text: t('scan.intro') }),
    ctx.notice ? h('p', { class: 'notice', attrs: { role: 'alert' }, text: ctx.notice }) : null,
    cameraBox,
    why,
    start,
    status,
    readBox,
    h('hr'),
    pick,
    file,
    h('p', { class: 'hint', text: t('scan.pictureHint') }),
  );
  if (ctx.autoStart) void beginCamera();
  return {
    element,
    dispose: () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onHidden);
      camera?.stop();
      camera = null;
    },
  };
}
