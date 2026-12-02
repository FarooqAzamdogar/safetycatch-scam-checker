// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// The result screen: one big verdict (icon + words + colour), the top reasons
// in plain language, what to do, the links with the website shown prominently,
// expandable details, and "Share this result".
//
// Everything shown here comes from untrusted input and is placed with
// textContent only.

import type { CheckResult, LinkResult, Reason } from '../../lib/check.ts';
import type { MessageKey, Translator } from '../../lib/i18n/index.ts';
import type { DisplayLevel, OpenAction } from '../../lib/open-policy.ts';
import type { Fact } from '../../lib/qr-view.ts';
import { buildShareText } from '../../lib/share-result.ts';
import { button, type Child, h, svgIcon } from '../dom.ts';
import { requestOpen } from '../open-dialog.ts';

/** How many reasons are shown before "Details". */
const TOP_REASONS = 3;

export interface ResultContext {
  t: Translator;
  /** Number of QR codes found in the scanned picture (1 or more). */
  count: number;
  /** The checked text was read from a picture by the app (it may hold reading mistakes). */
  fromPicture: boolean;
  /** Go back to checking or scanning. */
  onAgain: () => void;
  /** Say something to screen-reader users and show it briefly. */
  announce: (text: string) => void;
}

const levelKey = (level: DisplayLevel): MessageKey => `level.${level}`;

function badge(level: DisplayLevel, t: Translator): HTMLElement {
  return h('span', { class: `badge level-${level}` }, svgIcon(level), h('span', { text: t(levelKey(level)) }));
}

function factList(facts: readonly Fact[], t: Translator): HTMLElement | null {
  if (facts.length === 0) return null;
  const list = h('dl', { class: 'facts' });
  for (const fact of facts) {
    const value = h('dd', fact.code ? { class: 'code ltr', attrs: { dir: 'ltr' } } : null);
    if (fact.secret) {
      // Passwords are hidden until the person asks to see them.
      const hidden = '•'.repeat(8);
      const text = h('span', { text: hidden });
      const toggle = h('button', { class: 'button small', attrs: { type: 'button', 'aria-pressed': 'false' }, text: t('result.show') });
      toggle.addEventListener('click', () => {
        const show = toggle.getAttribute('aria-pressed') !== 'true';
        toggle.setAttribute('aria-pressed', String(show));
        toggle.textContent = t(show ? 'result.hide' : 'result.show');
        text.textContent = show ? fact.value : hidden;
      });
      value.append(text, ' ', toggle);
    } else {
      value.textContent = fact.value;
    }
    list.append(h('dt', { text: fact.label }), value);
  }
  return list;
}

function openControls(open: OpenAction | null, refused: boolean, domain: string, t: Translator): Child {
  if (open) {
    const label = t(open.target === 'web' ? 'open.link' : 'open.app');
    const control = button(label, open.friction === 'tap' ? 'secondary' : 'quiet', () => requestOpen(open, { domain }, t, control), 'open', {
      'data-action': 'open',
      'data-friction': open.friction,
    });
    return control;
  }
  return refused ? h('p', { class: 'refused', text: t('open.never') }) : null;
}

function linkCard(link: LinkResult, t: Translator): HTMLElement {
  const v = link.view;
  const card = h('article', { class: 'card link-card', attrs: { 'data-level': link.level, 'data-domain': v.domain } });
  // A badge only for links that are a problem themselves: a "safe" badge on a
  // link inside a scam message would say the wrong thing.
  if (link.level !== 'safe' && link.level !== 'low') card.append(badge(link.level, t));
  if (link.does) card.append(h('p', { class: 'does', text: link.does }));
  if (v.domain) {
    card.append(h('p', { class: 'label', text: t('result.website') }), h('p', { class: 'domain ltr', attrs: { dir: 'ltr' }, text: v.domain }));
    if (v.domainUnicode) {
      // An international name: show what it looks like AND its real encoded form.
      card.append(
        h('p', { class: 'idn' }, h('span', { class: 'label', text: `${t('result.looksLike')} ` }), h('bdi', { class: 'ltr', text: v.domainUnicode })),
        h('p', { class: 'idn' }, h('span', { class: 'label', text: `${t('result.realAddress')} ` }), h('bdi', { class: 'ltr', text: v.domain })),
      );
    }
  }
  card.append(h('p', { class: 'label', text: t('result.fullLink') }));
  const full = h('p', { class: 'url ltr', attrs: { dir: 'ltr' } });
  if (v.parts.domain) full.append(v.parts.before, h('b', { text: v.parts.domain }), v.parts.after);
  else full.textContent = v.shown;
  card.append(full);
  const facts = factList(link.facts, t);
  if (facts) card.append(facts);
  if (link.hint) card.append(h('p', { class: 'hint', text: link.hint }));
  const controls = openControls(link.open, link.refused, v.domain, t);
  if (controls) card.append(controls);
  return card;
}

function reasonItem(reason: Reason, full: boolean, t: Translator): HTMLElement {
  const item = h('li', { class: `reason level-${reason.severity}`, attrs: { 'data-rule': reason.id } }, svgIcon(reason.severity), h('div', null, h('p', { class: 'reason-title', text: reason.title })));
  if (full) {
    const body = item.lastElementChild as HTMLElement;
    body.append(h('p', { class: 'reason-detail', text: reason.detail }));
    if (reason.about) body.append(h('p', { class: 'reason-about ltr', attrs: { dir: 'ltr' }, text: reason.about }));
    if (reason.evidence) body.append(h('p', { class: 'reason-evidence' }, h('span', { class: 'label', text: `${t('result.sawLabel')} ` }), h('bdi', { class: 'ltr', text: reason.evidence })));
  }
  return item;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Build the result screen. */
export function renderResult(result: CheckResult, ctx: ResultContext): HTMLElement {
  const { t } = ctx;
  const level = result.display;
  const root = h('section', { class: 'result', attrs: { 'data-level': level, 'data-kind': result.kind, 'data-source': result.source } });

  const title = h('h1', { id: 'view-title', class: 'verdict-title', attrs: { tabindex: '-1' }, text: t(levelKey(level)) });
  root.append(h('div', { class: `verdict level-${level}` }, svgIcon(level, 'icon verdict-icon'), h('div', null, title, h('p', { class: 'verdict-sub', text: t(`verdict.${level}`) }))));

  const checked = h('p', { class: 'checked', text: t(`result.checked.${result.kind}`) });
  if (result.source === 'share') checked.append(' · ', t('result.shared'));
  root.append(checked);
  if (ctx.fromPicture) root.append(h('p', { class: 'note', attrs: { 'data-note': 'from-picture' }, text: t('result.fromPicture') }));
  if (ctx.count > 1) root.append(h('p', { class: 'note', text: t('result.multiCodes', { count: ctx.count }) }));
  if (result.notes.length > 0) root.append(h('ul', { class: 'notes' }, ...result.notes.map((n) => h('li', { class: 'note', attrs: { 'data-note': n.id }, text: n.text }))));

  // What this QR code does.
  const payload = result.payload;
  if (payload) {
    const card = h('section', { class: 'card payload', attrs: { 'data-payload': payload.kind } }, h('h2', { text: t('result.qrDoes') }), h('p', { class: 'does', text: payload.does }));
    const facts = factList(payload.facts, t);
    if (facts) card.append(facts);
    if (payload.hint) card.append(h('p', { class: 'hint', text: payload.hint }));
    const controls = openControls(result.open, result.refused, '', t);
    if (controls) card.append(controls);
    root.append(card);
  }
  if (result.preview) root.append(h('section', { class: 'card' }, h('h2', { text: t('result.messageLabel') }), h('p', { class: 'preview', text: result.preview })));

  // Why.
  const shown = result.reasons.filter((r) => r.severity !== 'safe');
  const why = h('section', { class: 'why' }, h('h2', { text: t('result.why') }));
  if (shown.length === 0) why.append(h('p', { text: t('result.noReasons') }));
  else why.append(h('ul', { class: 'reasons' }, ...shown.slice(0, TOP_REASONS).map((r) => reasonItem(r, false, t))));
  root.append(why);

  // What to do.
  if (result.advice.length > 0) {
    root.append(h('section', { class: 'todo' }, h('h2', { text: t('result.whatToDo') }), h('ul', { class: 'advice' }, ...result.advice.map((a) => h('li', { text: a })))));
  }

  // Links.
  if (result.links.length > 0) {
    root.append(h('section', { class: 'links' }, h('h2', { text: t('result.links') }), ...result.links.map((l) => linkCard(l, t))));
  }

  // Details: every finding with its explanation, and the raw content of a code.
  if (shown.length > 0 || payload) {
    const details = h('details', { class: 'details' }, h('summary', { text: t('result.details') }));
    if (shown.length > 0) details.append(h('ul', { class: 'reasons full' }, ...shown.map((r) => reasonItem(r, true, t))));
    if (payload && payload.content) {
      details.append(h('p', { class: 'label', text: t('result.contentLabel') }), h('p', { class: 'url ltr raw', attrs: { dir: 'ltr' }, text: payload.content }));
      // Copying is offered only for content without serious warning signs.
      if (level === 'safe' || level === 'low' || level === 'medium') {
        const copy = button(t('result.copy'), 'quiet', () => {
          void copyText(result.input.slice(0, 4096)).then((ok) => ctx.announce(t(ok ? 'result.copied' : 'result.copyFailed')));
        }, 'copy', { 'data-action': 'copy' });
        details.append(copy);
      }
    }
    root.append(details);
  }

  // Share this result (text only) and start again.
  const manual = h('div', { class: 'share-manual', attrs: { hidden: true } });
  const share = button(t('result.share'), 'secondary', () => {
    const text = buildShareText(result, t);
    void (async () => {
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ text });
          return;
        } catch (e) {
          if ((e as { name?: string } | null)?.name === 'AbortError') return; // the person closed the share sheet
        }
      }
      if (await copyText(text)) {
        ctx.announce(t('result.shareCopied'));
        return;
      }
      // Last resort: show the text so it can be copied by hand.
      const area = h('textarea', { class: 'share-text', attrs: { readonly: true, rows: '8', 'aria-label': t('result.shareManual') } });
      area.value = text;
      manual.replaceChildren(h('p', { text: t('result.shareManual') }), area);
      manual.hidden = false;
      area.focus();
      area.select();
    })();
  }, 'share', { 'data-action': 'share' });
  const again = button(t(result.kind === 'qr' ? 'result.scanAgain' : 'result.again'), 'primary', ctx.onAgain, 'back', { 'data-action': 'again' });
  root.append(h('div', { class: 'actions' }, again, share), h('p', { class: 'hint', text: t('result.shareHint') }), manual);
  return root;
}
