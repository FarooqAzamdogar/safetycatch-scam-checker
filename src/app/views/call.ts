// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// "Is this call real?": a short offline guide for the moment of a suspicious
// phone call. The app cannot hear or check a call; this page says what to
// listen for, what to do, and how a family code word works.

import type { MessageKey, Translator } from '../../lib/i18n/index.ts';
import { button, h } from '../dom.ts';

export interface CallContext {
  t: Translator;
  onBack: () => void;
}

/** What a real bank, police officer or relative does not ask for on the phone. */
const CALL_FLAGS: readonly MessageKey[] = ['call.flag1', 'call.flag2', 'call.flag3', 'call.flag4', 'call.flag5', 'call.flag6', 'call.flag7'];
const CALL_STEPS: readonly MessageKey[] = ['call.do1', 'call.do2', 'call.do3', 'call.do4'];

export function renderCall(ctx: CallContext): HTMLElement {
  const { t } = ctx;
  return h(
    'section',
    { class: 'view call' },
    h('h1', { id: 'view-title', attrs: { tabindex: '-1' }, text: t('call.title') }),
    h('p', { class: 'intro', text: t('call.intro') }),
    h('section', { class: 'card' }, h('h2', { text: t('call.flagsTitle') }), h('ul', { class: 'bullets', id: 'call-flags' }, ...CALL_FLAGS.map((k) => h('li', { text: t(k) })))),
    h('section', { class: 'card' }, h('h2', { text: t('call.doTitle') }), h('ol', { class: 'steps', id: 'call-steps' }, ...CALL_STEPS.map((k) => h('li', { text: t(k) })))),
    h('section', { class: 'card' }, h('h2', { text: t('call.wordTitle') }), h('p', { text: t('call.word1') }), h('p', { text: t('call.word2') })),
    h('p', { class: 'hint', text: t('call.limit') }),
    button(t('call.back'), 'secondary', ctx.onBack, 'message', { id: 'call-back' }),
  );
}
