// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// "Share this result": plain text a person can send to a family member to ask
// for a second opinion. It contains the verdict, the reasons and the advice.
//
// It deliberately leaves out the message itself and the QR payload (they can
// hold codes, passwords or private details), and it "defangs" website names
// (`bad[.]example`) so the receiving app does not turn them into tappable links.

import type { CheckResult } from './check.ts';
import type { MessageKey, Translator } from './i18n/index.ts';
import { defang, defangText, stripIsolates } from './text.ts';

/** At most this many reasons, advice lines and websites go into the shared text. */
export const SHARE_MAX_ITEMS = 4;

const KIND_KEY: Readonly<Record<CheckResult['kind'], MessageKey>> = {
  message: 'history.message',
  link: 'history.link',
  qr: 'history.qr',
};

/** Build the text for the system share sheet (or the clipboard). */
export function buildShareText(result: CheckResult, t: Translator): string {
  const lines: string[] = [t('result.shareIntro'), ''];
  lines.push(`${t(KIND_KEY[result.kind])}: ${t(`level.${result.display}`).toUpperCase()}`);
  if (result.payload) lines.push(defangText(result.payload.does));

  const sites: string[] = [];
  for (const link of result.links) {
    const site = link.view.domain || `${link.view.scheme}:`;
    const shown = defang(site);
    if (site !== ':' && !sites.includes(shown)) sites.push(shown);
  }
  if (sites.length > 0) lines.push(`${t('result.website')}: ${sites.slice(0, SHARE_MAX_ITEMS).join(', ')}`);

  const reasons = result.reasons.filter((r) => r.severity !== 'safe').slice(0, SHARE_MAX_ITEMS);
  if (reasons.length > 0) {
    lines.push('', `${t('result.why')}:`);
    for (const r of reasons) lines.push(`- ${defangText(r.title)}`);
  }
  if (result.advice.length > 0) {
    lines.push('', `${t('result.whatToDo')}:`);
    for (const a of result.advice.slice(0, SHARE_MAX_ITEMS)) lines.push(`- ${a}`);
  }
  lines.push('', t('result.shareOutro'));
  // Isolates help on screen but show up as odd characters in some chat apps.
  return stripIsolates(lines.join('\n'));
}
