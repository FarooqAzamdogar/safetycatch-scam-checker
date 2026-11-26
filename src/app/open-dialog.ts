// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Opening a link or handing over to another app. SafetyCatch never opens
// anything by itself: every path here starts from a tap on a button, and the
// riskier the verdict, the more deliberate the step.
//
//  - tap:        the labelled button opens it.
//  - confirm:    a dialog shows the destination and asks again.
//  - deliberate: the person must tick "I understand the risk" and then wait a
//                few seconds before "Open anyway" unlocks. The safe choice has
//                the focus. This is not a reflex click.

import type { Translator } from '../lib/i18n/index.ts';
import { DELIBERATE_WAIT_SECONDS, type OpenAction, openTarget } from '../lib/open-policy.ts';
import { visible } from '../lib/text.ts';
import { button, h, svgIcon } from './dom.ts';

/** Open the address. The scheme is checked once more at the last moment. */
export function openNow(action: OpenAction): void {
  const target = openTarget(action.href);
  if (!target) return;
  const a = document.createElement('a');
  a.href = target.href;
  // Web links open in the browser; app links (call, text, payment) hand over without leaving a blank tab.
  a.target = target.target === 'web' ? '_blank' : '_self';
  a.rel = 'noopener noreferrer';
  a.referrerPolicy = 'no-referrer';
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** What the dialog shows about the destination. */
export interface Destination {
  /** The website name, when there is one. */
  domain: string;
}

/**
 * Start opening: directly for a plain tap, otherwise through a dialog.
 * @param trigger  the button that was tapped (focus returns to it)
 */
export function requestOpen(action: OpenAction, destination: Destination, t: Translator, trigger: HTMLElement): void {
  if (action.friction === 'tap') {
    openNow(action);
    return;
  }
  const deliberate = action.friction === 'deliberate';
  const title = h('h2', { id: 'open-title', text: t(deliberate ? 'open.warnTitle' : 'open.confirmTitle') });
  const where = h(
    'div',
    { class: 'destination' },
    destination.domain ? h('p', { class: 'domain ltr', attrs: { dir: 'ltr' }, text: destination.domain }) : null,
    h('p', { class: 'url ltr', attrs: { dir: 'ltr' }, text: visible(action.href, { max: 300, oneLine: true }) }),
  );
  const dialog = h('dialog', { class: `open-dialog${deliberate ? ' danger' : ''}`, attrs: { 'aria-labelledby': 'open-title' } });
  let ticker: ReturnType<typeof setInterval> | undefined;
  const close = (): void => {
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else finish();
  };
  const finish = (): void => {
    if (ticker !== undefined) clearInterval(ticker);
    dialog.remove();
    trigger.focus();
  };
  dialog.addEventListener('close', finish);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close(); // a tap on the dimmed background cancels
  });

  const go = button(t(deliberate ? 'open.goAnyway' : 'open.go'), deliberate ? 'danger' : 'primary', () => {
    if (go.disabled) return;
    close();
    openNow(action);
  }, 'open', { 'data-action': 'open-confirm' });
  const back = button(t(deliberate ? 'open.back' : 'open.cancel'), deliberate ? 'primary' : 'secondary', close, deliberate ? 'back' : undefined, { autofocus: true, 'data-action': 'open-cancel' });

  if (deliberate) {
    go.disabled = true;
    const box = h('input', { id: 'open-understand', attrs: { type: 'checkbox' } });
    const wait = h('p', { class: 'wait', attrs: { role: 'status', 'aria-live': 'polite' } });
    box.addEventListener('change', () => {
      if (ticker !== undefined) clearInterval(ticker);
      ticker = undefined;
      go.disabled = true;
      wait.textContent = '';
      if (!box.checked) return;
      let left = DELIBERATE_WAIT_SECONDS;
      wait.textContent = t('open.warnWait', { seconds: left });
      ticker = setInterval(() => {
        left--;
        if (left > 0) {
          wait.textContent = t('open.warnWait', { seconds: left });
          return;
        }
        if (ticker !== undefined) clearInterval(ticker);
        ticker = undefined;
        go.disabled = false;
        wait.textContent = t('open.warnReady');
      }, 1000);
    });
    dialog.append(
      h('div', { class: 'dialog-head' }, svgIcon('high', 'icon big'), title),
      h('p', { text: t('open.warnBody') }),
      where,
      h('label', { class: 'check-row', attrs: { for: 'open-understand' } }, box, h('span', { text: t('open.warnCheck') })),
      wait,
      h('div', { class: 'dialog-actions' }, back, go),
    );
  } else {
    dialog.append(title, h('p', { text: t('open.confirmBody') }), where, h('div', { class: 'dialog-actions' }, back, go));
  }

  document.body.appendChild(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}
