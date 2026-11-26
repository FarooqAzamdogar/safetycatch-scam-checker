// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Runs the engine on what the person shared, pasted or scanned and combines
// the separate verdicts (message, each link, sign-in flow, QR payload) into
// ONE result for the result screen. Pure logic: no DOM, no storage, no network.
//
// How the overall verdict is combined (see docs/ARCHITECTURE.md):
//  1. The level is the most severe level of any part.
//  2. Reasons from all parts are merged, de-duplicated and sorted, most severe first.
//  3. Advice comes from the parts that raised a warning, most severe first, at most 4 lines.
//  4. If any part failed, the result is never "safe": below medium it shows "could not check".
//  5. If not everything was checked (text too long, too many links), the result is at least "low".
//  6. A device sign-in code link that arrives inside a message is at least "high".

import {
  analyzeAuthFlow,
  analyzeMessage,
  analyzeQrPayload,
  analyzeUrl,
  type Finding,
  levelRank,
  localize,
  maxLevel,
  type RiskLevel,
  type Verdict,
} from 'safetycatch-engine';
import type { Translator } from './i18n/index.ts';
import { describeLink, findAppLinks, findLinks, isSingleLink, linkKey, type LinkView, MAX_LINKS, schemeOf } from './links.ts';
import { type DisplayLevel, type OpenAction, openActionFor, severityRank } from './open-policy.ts';
import { describePayload, type Fact, type PayloadView } from './qr-view.ts';
import { safeSlice, visible } from './text.ts';

/** Longest input that is analysed. The engine has the same limit. */
export const MAX_INPUT_CHARS = 100_000;
/** At most this many advice lines are shown. */
export const MAX_ADVICE = 4;

export type CheckKind = 'message' | 'link' | 'qr';
/** Where the input came from. */
export type CheckSource = 'paste' | 'share' | 'camera' | 'picture';
/** Which part of the check a reason came from. */
type Origin = 'message' | 'link' | 'qr' | 'app';
type NoteId = 'truncated' | 'links-capped' | 'partly-english' | 'part-failed';

/** One reason behind the verdict, ready to show. */
export interface Reason {
  /** Engine rule id, or `app.*` for the few rules the app adds. */
  id: string;
  severity: RiskLevel;
  title: string;
  detail: string;
  /** Sanitised excerpt of what was seen. */
  evidence?: string;
  origin: Origin;
  /** The website or scheme the reason is about, when it concerns one link. */
  about?: string;
}

/** A side note under the verdict. */
interface Note {
  id: NoteId;
  text: string;
}

/** One link of the result. */
export interface LinkResult {
  view: LinkView;
  /** This link's own level. */
  level: DisplayLevel;
  /** Plain sentence for links that do more than open a page ("Links a new device to your ... account"). */
  does?: string;
  facts: Fact[];
  hint?: string;
  /** How it may be opened, or null when SafetyCatch will not open it. */
  open: OpenAction | null;
  /** True when the screen should say that SafetyCatch will not open it. */
  refused: boolean;
}

/** Everything the result screen shows. */
export interface CheckResult {
  kind: CheckKind;
  source: CheckSource;
  locale: string;
  /** Combined level on the engine's scale. */
  level: RiskLevel;
  /** What the big verdict shows: the level, or `unknown` when the check could not finish. */
  display: DisplayLevel;
  /** True when part of the analysis failed. */
  incomplete: boolean;
  /** All reasons, most severe first. */
  reasons: Reason[];
  /** What to do next, most important first. Empty for a clean result. */
  advice: string[];
  links: LinkResult[];
  notes: Note[];
  /** Sanitised start of the checked message ('' for links and QR codes). */
  preview: string;
  /** For QR codes: what the code does. */
  payload?: PayloadView;
  /** For QR codes that hand over to an app (call, text, payment): how it may be opened. */
  open: OpenAction | null;
  /** For QR codes: true when the screen should say that SafetyCatch will not open it. */
  refused: boolean;
  /** The checked input, kept in memory only so the result can be redone in another language. */
  input: string;
}

/** Settings for one check. */
export interface CheckOptions {
  /** Interface language; findings are translated with the engine's `localize`. */
  locale: string;
  /** The app's translator (for the few strings the app adds itself). */
  t: Translator;
  source: CheckSource;
}

/** One engine verdict plus where it came from. */
export interface Part {
  verdict: Verdict;
  origin: Origin;
  about?: string;
}

/** Result of {@link combineVerdicts}. */
export interface Combined {
  level: RiskLevel;
  display: DisplayLevel;
  incomplete: boolean;
  truncated: boolean;
  /** True when the engine had no translation for some strings. */
  untranslated: boolean;
  reasons: Reason[];
  advice: string[];
}

function isIncomplete(v: Verdict): boolean {
  return v.meta?.['incomplete'] === true;
}

function toReason(f: Finding, origin: Origin, about: string | undefined): Reason {
  const reason: Reason = { id: f.ruleId, severity: f.severity, title: safeSlice(f.title, 300), detail: safeSlice(f.detail, 900), origin };
  if (f.evidence) reason.evidence = safeSlice(f.evidence, 200);
  if (about) reason.about = about;
  return reason;
}

/** The level to show: `unknown` when the check failed part-way and found nothing serious. */
export function displayLevel(level: RiskLevel, incomplete: boolean): DisplayLevel {
  return incomplete && levelRank(level) < levelRank('medium') ? 'unknown' : level;
}

/** The more worrying of two display levels (`unknown` ranks between `low` and `medium`). */
export function worseLevel(a: DisplayLevel, b: DisplayLevel): DisplayLevel {
  return severityRank(a) >= severityRank(b) ? a : b;
}

/**
 * Combine several engine verdicts (and reasons the app adds) into one overall
 * verdict. See the rules at the top of this file.
 */
export function combineVerdicts(parts: readonly Part[], extra: readonly Reason[] = [], fallbackAdvice = ''): Combined {
  let level: RiskLevel = 'safe';
  let incomplete = false;
  let truncated = false;
  let untranslated = false;
  const all: Reason[] = [];
  for (const part of parts) {
    const v = part.verdict;
    level = maxLevel(level, v.level);
    if (isIncomplete(v)) incomplete = true;
    if (v.truncated === true) truncated = true;
    const missing = v.meta?.['untranslated'];
    if (typeof missing === 'number' && missing > 0) untranslated = true;
    for (const f of v.findings ?? []) all.push(toReason(f, part.origin, part.about));
  }
  for (const r of extra) {
    level = maxLevel(level, r.severity);
    all.push(r);
  }

  // The message analyzer repeats what it found in each link. Keep the copy that names the link.
  const linkRules = new Set(all.filter((r) => r.origin !== 'message').map((r) => r.id));
  const seen = new Set<string>();
  const reasons: Reason[] = [];
  for (const r of all) {
    if (r.origin === 'message' && linkRules.has(r.id)) continue;
    const key = `${r.id}|${r.evidence ?? ''}|${r.about ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    reasons.push(r);
  }
  reasons.sort((a, b) => levelRank(b.severity) - levelRank(a.severity));

  // Advice from the parts that raised a warning, most severe first.
  const advice: string[] = [];
  if (level !== 'safe' || incomplete) {
    const ordered = parts.filter((p) => p.verdict.level !== 'safe').sort((a, b) => levelRank(b.verdict.level) - levelRank(a.verdict.level));
    for (const p of ordered) for (const line of p.verdict.advice ?? []) if (line && !advice.includes(line)) advice.push(line);
    if (advice.length === 0 && fallbackAdvice) advice.push(fallbackAdvice);
  }
  return { level, display: displayLevel(level, incomplete), incomplete, truncated, untranslated, reasons, advice: advice.slice(0, MAX_ADVICE) };
}

interface PendingLink {
  view: LinkView;
  level: RiskLevel;
  incomplete: boolean;
  payload?: PayloadView;
  neverOpen: boolean;
}

function buildNotes(c: Combined, o: CheckOptions, capped: boolean, overLong: boolean): Note[] {
  const notes: Note[] = [];
  if (c.truncated || overLong) notes.push({ id: 'truncated', text: o.t('note.truncated') });
  if (capped) notes.push({ id: 'links-capped', text: o.t('note.linksCapped', { count: MAX_LINKS }) });
  if (c.incomplete && c.display !== 'unknown') notes.push({ id: 'part-failed', text: o.t('note.partFailed') });
  if (c.untranslated && o.locale !== 'en') notes.push({ id: 'partly-english', text: o.t('note.partlyEnglish') });
  return notes;
}

/**
 * Links that arrive by paste, share or message also go through the QR analyzer (it knows what a
 * link DOES). Since engine 0.1.1 that analyzer adds findings that only apply to scanned codes
 * (rule ids ending in ".from-qr"). Drop them here so a pasted link is never described as coming
 * from a QR code; the level then follows the remaining findings.
 */
function notFromQr(v: Verdict): Verdict {
  const findings = v.findings.filter((f) => !f.ruleId.endsWith('.from-qr'));
  if (findings.length === v.findings.length) return v;
  return { ...v, findings, level: findings.length > 0 ? maxLevel(...findings.map((f) => f.severity)) : 'safe' };
}

function partialReason(o: CheckOptions): Reason {
  return { id: 'app.partial-check', severity: 'low', title: o.t('reason.partial.title'), detail: o.t('reason.partial.detail'), origin: 'app' };
}

/**
 * Check a pasted or shared text: a message, or a single link.
 * Returns null when there is nothing to check.
 */
export function checkText(input: string, o: CheckOptions): CheckResult | null {
  if (typeof input !== 'string') return null;
  const overLong = input.length > MAX_INPUT_CHARS;
  const text = overLong ? input.slice(0, MAX_INPUT_CHARS) : input;
  if (text.trim() === '') return null;
  const loc = (v: Verdict): Verdict => localize(v, o.locale);
  const single = isSingleLink(text);
  const parts: Part[] = [];
  const extra: Reason[] = [];
  const pending: PendingLink[] = [];
  let capped = false;

  const addWebLink = (url: string, raw: string): void => {
    const view = describeLink(url, raw);
    const about = view.domain || safeSlice(view.shown, 60);
    // The QR analyzer also knows what certain web links DO (link a device,
    // connect a wallet, download an app file), so every link goes through it too.
    // A link in a message is checked as one that came in a message (a sign-in
    // code link someone sent is high). The message check already ran the
    // sign-in check on every link, so in a message the link's own sign-in
    // verdict only sets the level shown on the link, not a second reason.
    const auth = loc(analyzeAuthFlow(url, single ? undefined : { via: 'message' }));
    const verdicts = [loc(analyzeUrl(url)), auth, notFromQr(loc(analyzeQrPayload(url)))];
    for (const verdict of verdicts) if (single || verdict !== auth) parts.push({ verdict, origin: 'link', about });
    const level = maxLevel(...verdicts.map((v) => v.level));
    const payload = describePayload(url, verdicts[2] as Verdict, o.t);
    const link: PendingLink = { view, level, incomplete: verdicts.some(isIncomplete), neverOpen: payload.neverOpen };
    if (payload.kind !== 'link') link.payload = payload;
    pending.push(link);
  };

  const addAppLink = (raw: string): void => {
    const about = `${schemeOf(raw)}:`;
    const qr = loc(analyzeQrPayload(raw));
    const url = loc(analyzeUrl(raw));
    // The link analyzer knows the dangerous schemes (javascript:, data:, file:...).
    const worse = levelRank(url.level) > levelRank(qr.level);
    parts.push({ verdict: qr, origin: 'link', about });
    if (worse) parts.push({ verdict: url, origin: 'link', about });
    const payload = describePayload(raw, qr, o.t, { dangerous: isCodeRunningLink(qr) || (worse && levelRank(url.level) >= levelRank('medium')) });
    pending.push({ view: describeLink(raw), level: worse ? url.level : qr.level, incomplete: isIncomplete(qr) || (worse && isIncomplete(url)), payload, neverOpen: payload.neverOpen });
  };

  if (single) {
    const one = text.trim();
    const scheme = schemeOf(one);
    if (scheme !== '' && scheme !== 'http' && scheme !== 'https') addAppLink(one);
    else {
      const found = findLinks(one, 1).links[0];
      addWebLink(found?.url ?? one, found?.raw ?? one);
    }
  } else {
    parts.push({ verdict: loc(analyzeMessage(text)), origin: 'message' });
    const found = findLinks(text);
    capped = found.more;
    for (const link of found.links) addWebLink(link.url, link.raw);
    for (const raw of findAppLinks(text)) addAppLink(raw);
  }
  if (capped || overLong) extra.push(partialReason(o));

  const c = combineVerdicts(parts, extra, o.t('advice.fallback'));
  const links = pending.map((p): LinkResult => {
    const own = displayLevel(p.level, p.incomplete);
    // A link inside a risky message is opened with the friction of the whole message.
    const open = openActionFor(p.view.href, worseLevel(own, c.display), p.neverOpen);
    const link: LinkResult = { view: p.view, level: own, facts: p.payload?.facts ?? [], open, refused: open === null && (p.neverOpen || (p.payload?.opensSomething ?? true)) };
    if (p.payload) {
      link.does = p.payload.does;
      if (p.payload.hint) link.hint = p.payload.hint;
    }
    return link;
  });
  return {
    kind: single ? 'link' : 'message',
    source: o.source,
    locale: o.locale,
    level: c.level,
    display: c.display,
    incomplete: c.incomplete,
    reasons: c.reasons,
    advice: c.advice,
    links,
    notes: buildNotes(c, o, capped, overLong),
    preview: single ? '' : visible(text, { max: 280 }),
    open: null,
    refused: false,
    input: text,
  };
}

/**
 * True when the engine itself says a payload runs code or opens a system tool instead of a page
 * (javascript:, data:, file:, search-ms: ...). Engine 0.1.1 and later mark these directly; older
 * engines rated them "opens an app", which the link-analyzer comparison below still covers.
 */
function isCodeRunningLink(v: Verdict): boolean {
  return v.meta?.['type'] === 'dangerous-link' || v.findings.some((f) => f.ruleId === 'qr.dangerous-link');
}

/** Check a decoded QR payload. Always returns a result (an empty code is a result too). */
export function checkQr(input: string, o: CheckOptions): CheckResult {
  const overLong = input.length > MAX_INPUT_CHARS;
  const payload = overLong ? input.slice(0, MAX_INPUT_CHARS) : input;
  const loc = (v: Verdict): Verdict => localize(v, o.locale);
  const qr = loc(analyzeQrPayload(payload));
  const type = qr.meta?.['type'];
  const hasScheme = schemeOf(payload) !== '' && !/\s/.test(payload.trim());

  // Plain text in a code is checked like a message, including the links inside it.
  if (type === 'text' && !hasScheme) {
    // Pass the uncut input so that an over-long text is still reported as partly checked.
    const asText = checkText(input, o);
    if (asText) return { ...asText, kind: 'qr', preview: '', payload: describePayload(payload, qr, o.t) };
  }

  const parts: Part[] = [{ verdict: qr, origin: 'qr' }];
  let dangerous = isCodeRunningLink(qr);
  if (!dangerous && hasScheme && (type === 'text' || qr.findings.some((f) => f.ruleId === 'qr.app-link'))) {
    // The QR analyzer treats every unknown scheme as "opens an app". The link
    // analyzer knows the dangerous ones (javascript:, data:, file:...).
    const url = loc(analyzeUrl(payload));
    if (levelRank(url.level) > levelRank(qr.level)) {
      parts.push({ verdict: url, origin: 'qr' });
      dangerous = levelRank(url.level) >= levelRank('medium');
    }
  }
  const view = describePayload(payload, qr, o.t, { dangerous });
  const c = combineVerdicts(parts, overLong ? [partialReason(o)] : [], o.t('advice.fallback'));

  const links: LinkResult[] = [];
  let open: OpenAction | null = null;
  let refused = false;
  if (view.url !== undefined) {
    const link = describeLink(view.url, payload);
    // Only offer to open exactly the address the engine analysed.
    const analysed = typeof qr.meta?.['url'] === 'string' ? qr.meta['url'] : '';
    const same = analysed === '' || analysed.endsWith('…') || linkKey(analysed) === linkKey(view.url);
    const action = same ? openActionFor(link.href, c.display, view.neverOpen) : null;
    links.push({ view: link, level: c.display, facts: [], open: action, refused: action === null });
  } else {
    open = openActionFor(payload.trim(), c.display, view.neverOpen);
    refused = open === null && view.opensSomething;
  }
  return {
    kind: 'qr',
    source: o.source,
    locale: o.locale,
    level: c.level,
    display: c.display,
    incomplete: c.incomplete,
    reasons: c.reasons,
    advice: c.advice,
    links,
    notes: buildNotes(c, o, false, overLong),
    preview: '',
    payload: view,
    open,
    refused,
    input: payload,
  };
}
