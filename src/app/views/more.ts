// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// "More": language, the optional history, how to install, privacy, limits.

import type { HistoryEntry } from '../../lib/history.ts';
import { LOCALES, type MessageKey, type Translator } from '../../lib/i18n/index.ts';
import { button, h, svgIcon } from '../dom.ts';

export interface MoreContext {
  t: Translator;
  /** Language in use. */
  locale: string;
  /** The saved choice, or null when following the device. */
  localeChoice: string | null;
  onLocale: (choice: string | null) => void;
  historyOn: boolean;
  history: readonly HistoryEntry[];
  onHistoryToggle: (on: boolean) => void;
  onHistoryClear: () => void;
  /** True when the browser offered to install the app. */
  canInstall: boolean;
  onInstall: () => void;
  installed: boolean;
  offlineReady: boolean;
  updateReady: boolean;
  onUpdate: () => void;
  version: string;
  engineVersion: string;
}

const KIND_KEY: Readonly<Record<HistoryEntry['kind'], MessageKey>> = { message: 'history.message', link: 'history.link', qr: 'history.qr' };

function steps(t: Translator, keys: readonly MessageKey[]): HTMLElement {
  return h('ol', { class: 'steps' }, ...keys.map((k) => h('li', { text: t(k) })));
}

function bullets(t: Translator, keys: readonly MessageKey[]): HTMLElement {
  return h('ul', { class: 'bullets' }, ...keys.map((k) => h('li', { text: t(k) })));
}

function historyList(ctx: MoreContext): HTMLElement {
  const { t } = ctx;
  if (ctx.history.length === 0) return h('p', { class: 'hint', id: 'history-empty', text: t('more.historyEmpty') });
  let when: Intl.DateTimeFormat | null = null;
  try {
    when = new Intl.DateTimeFormat(ctx.locale, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    when = null;
  }
  const list = h('ul', { class: 'history', id: 'history-list' });
  for (const entry of ctx.history) {
    const label = entry.label ? h('bdi', { class: 'ltr history-label', text: entry.label }) : null;
    list.append(
      h(
        'li',
        { class: `history-item level-${entry.level}` },
        svgIcon(entry.level),
        h(
          'div',
          null,
          h('p', { class: 'history-main' }, h('span', { text: `${t(KIND_KEY[entry.kind])}: ${t(`level.${entry.level}`)}` })),
          label ? h('p', null, label) : null,
          h('p', { class: 'history-time', text: when ? when.format(new Date(entry.at)) : new Date(entry.at).toISOString() }),
        ),
      ),
    );
  }
  return list;
}

export function renderMore(ctx: MoreContext): HTMLElement {
  const { t } = ctx;

  // Language picker.
  const select = h('select', { id: 'language', class: 'input' });
  select.append(h('option', { attrs: { value: '' }, text: t('more.languageAuto') }));
  for (const info of LOCALES) select.append(h('option', { attrs: { value: info.code, lang: info.code }, text: info.name }));
  select.value = ctx.localeChoice ?? '';
  select.addEventListener('change', () => ctx.onLocale(select.value === '' ? null : select.value));

  // History.
  const toggle = h('input', { id: 'history-toggle', attrs: { type: 'checkbox' } });
  toggle.checked = ctx.historyOn;
  toggle.addEventListener('change', () => ctx.onHistoryToggle(toggle.checked));

  const install = h('section', { class: 'card' }, h('h2', { text: t('more.install') }));
  if (ctx.installed) install.append(h('p', { class: 'ok', text: t('more.installed') }));
  else if (ctx.canInstall) install.append(button(t('more.installButton'), 'primary', ctx.onInstall, undefined, { id: 'install-button' }));
  install.append(
    h('h3', { text: t('more.android') }),
    steps(t, ['more.android1', 'more.android2', 'more.android3']),
    h('h3', { text: t('more.ios') }),
    steps(t, ['more.ios1', 'more.ios2']),
    h('p', { class: 'hint', text: t('more.ios3') }),
  );

  const about = h(
    'section',
    { class: 'card' },
    h('h2', { text: t('more.about') }),
    h('p', { id: 'about-version', text: t('more.version', { version: ctx.version, engine: ctx.engineVersion }) }),
    h('p', { id: 'offline-state', text: t(ctx.offlineReady ? 'more.offlineReady' : 'more.offlineNotReady') }),
    h('p', { text: t('more.license') }),
    // A file of this app itself, stored for offline use like everything else.
    h('p', null, h('a', { class: 'text-link', attrs: { href: './licenses.txt', target: '_blank', rel: 'noopener' }, text: t('more.licenses') })),
  );
  if (ctx.updateReady) about.append(h('p', { class: 'notice', text: t('more.update') }), button(t('more.updateButton'), 'primary', ctx.onUpdate, undefined, { id: 'update-button' }));

  return h(
    'section',
    { class: 'view more' },
    h('h1', { id: 'view-title', attrs: { tabindex: '-1' }, text: t('more.title') }),
    h('section', { class: 'card' }, h('h2', null, h('label', { attrs: { for: 'language' }, text: t('more.language') })), select, h('p', { class: 'hint', text: t('more.reviewNote') })),
    h(
      'section',
      { class: 'card' },
      h('h2', { text: t('more.history') }),
      h('label', { class: 'check-row', attrs: { for: 'history-toggle' } }, toggle, h('span', { text: t('more.historyToggle') })),
      h('p', { class: 'hint', text: t('more.historyHint') }),
      ctx.historyOn ? historyList(ctx) : null,
      ctx.historyOn && ctx.history.length > 0 ? button(t('more.historyClear'), 'secondary', ctx.onHistoryClear, undefined, { id: 'history-clear' }) : null,
    ),
    install,
    h('section', { class: 'card' }, h('h2', { text: t('more.privacy') }), bullets(t, ['more.privacy1', 'more.privacy2', 'more.privacy3'])),
    h('section', { class: 'card' }, h('h2', { text: t('more.limits') }), bullets(t, ['more.limits1', 'more.limits2', 'more.limits3', 'more.limits4'])),
    about,
  );
}
