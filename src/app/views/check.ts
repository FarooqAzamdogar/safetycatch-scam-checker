// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// "Check a message or link": a large text box, a Paste button and a Check
// button. This is the path that works everywhere, including on iPhone.

import type { Translator } from '../../lib/i18n/index.ts';
import { button, h } from '../dom.ts';

export interface CheckContext {
  t: Translator;
  /** Text currently in the box (kept while the person moves between screens). */
  draft: string;
  onDraft: (text: string) => void;
  /** Check the text. Resolves when the result screen is shown or an error was reported. */
  onCheck: (text: string) => Promise<void>;
  onScan: () => void;
  /** Open the guide for a suspicious phone call. */
  onCall: () => void;
  /** A message to show above the form (for example "Nothing was shared"). */
  notice: string | null;
}

/** Read the clipboard after a tap on "Paste". Returns null when the browser does not allow it. */
async function readClipboard(): Promise<string | null> {
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') return null;
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

export function renderCheck(ctx: CheckContext): HTMLElement {
  const { t } = ctx;
  const status = h('p', { class: 'form-status', id: 'check-status', attrs: { role: 'status', 'aria-live': 'polite' } });
  const input = h('textarea', {
    id: 'check-input',
    class: 'input',
    attrs: { rows: '6', placeholder: t('check.placeholder'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', dir: 'auto', 'aria-describedby': 'check-status' },
  });
  input.value = ctx.draft;
  input.addEventListener('input', () => {
    ctx.onDraft(input.value);
    status.textContent = '';
  });

  const submit = button(t('check.submit'), 'primary large', () => {
    const text = input.value;
    if (text.trim() === '') {
      status.textContent = t('check.empty');
      input.focus();
      return;
    }
    submit.disabled = true;
    status.textContent = t('check.working');
    void ctx.onCheck(text).finally(() => {
      submit.disabled = false;
    });
  }, 'safe', { id: 'check-submit' });

  const paste = button(t('check.paste'), 'secondary', () => {
    void readClipboard().then((text) => {
      if (text === null) {
        // Graceful fallback: the person pastes by hand.
        status.textContent = t('check.pasteFailed');
        input.focus();
        return;
      }
      if (text.trim() === '') {
        status.textContent = t('check.pasteEmpty');
        return;
      }
      input.value = text.slice(0, 100_000);
      ctx.onDraft(input.value);
      status.textContent = '';
      submit.focus();
    });
  }, 'paste', { id: 'check-paste' });

  const clearButton = button(t('check.clear'), 'quiet', () => {
    input.value = '';
    ctx.onDraft('');
    status.textContent = '';
    input.focus();
  }, undefined, { id: 'check-clear' });

  return h(
    'section',
    { class: 'view check' },
    h('h1', { id: 'view-title', attrs: { tabindex: '-1' }, text: t('check.title') }),
    h('p', { class: 'intro', text: t('check.intro') }),
    ctx.notice ? h('p', { class: 'notice', attrs: { role: 'alert' }, text: ctx.notice }) : null,
    h('label', { class: 'label', attrs: { for: 'check-input' }, text: t('check.inputLabel') }),
    input,
    h('div', { class: 'row' }, paste, clearButton),
    submit,
    status,
    h('hr'),
    button(t('check.scanCta'), 'secondary large', ctx.onScan, 'qr', { id: 'check-scan' }),
    button(t('check.callCta'), 'secondary large', ctx.onCall, undefined, { id: 'check-call' }),
    h('p', { class: 'privacy', text: t('app.networkNone') }),
  );
}
