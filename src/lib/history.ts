// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Optional local history. It is OFF unless the person turns it on, it lives
// only in this browser's storage, and it keeps the minimum that makes a list
// useful: when, what kind of thing, the verdict, and the website name when
// there is one. It never stores the message, the full link or the QR payload.

import type { CheckKind, CheckResult } from './check.ts';
import type { DisplayLevel } from './open-policy.ts';
import { visible } from './text.ts';

/** Newest entries kept; older ones are dropped. */
export const HISTORY_MAX = 50;
/** Longest label stored. */
export const HISTORY_LABEL_MAX = 80;

/** One remembered check. */
export interface HistoryEntry {
  /** When it was checked (milliseconds since 1970). */
  at: number;
  kind: CheckKind;
  level: DisplayLevel;
  /** Website name for links, and for messages and codes with a link; '' when there is none. */
  label: string;
}

const KINDS: readonly string[] = ['message', 'link', 'qr'];
const LEVELS: readonly string[] = ['safe', 'low', 'medium', 'high', 'critical', 'unknown'];

/** Build the entry for a finished check. Only the minimum is taken from the result. */
export function entryFor(result: CheckResult, now: number): HistoryEntry {
  const first = result.links[0]?.view;
  const label = first ? first.domain || first.scheme : '';
  return { at: now, kind: result.kind, level: result.display, label: visible(label, { max: HISTORY_LABEL_MAX, oneLine: true }) };
}

/** Add an entry at the front and keep at most {@link HISTORY_MAX}. Returns a new list. */
export function addEntry(list: readonly HistoryEntry[], entry: HistoryEntry, max: number = HISTORY_MAX): HistoryEntry[] {
  return [entry, ...list].slice(0, Math.max(0, max));
}

function isEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v['at'] === 'number' &&
    Number.isFinite(v['at']) &&
    typeof v['kind'] === 'string' &&
    KINDS.includes(v['kind']) &&
    typeof v['level'] === 'string' &&
    LEVELS.includes(v['level']) &&
    typeof v['label'] === 'string'
  );
}

/**
 * Read a stored history. Storage is untrusted (another script, an old version
 * or a broken write could have changed it), so anything malformed is dropped.
 */
export function parseHistory(json: string | null | undefined, max: number = HISTORY_MAX): HistoryEntry[] {
  if (typeof json !== 'string' || json.length === 0 || json.length > 200_000) return [];
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: HistoryEntry[] = [];
  for (const item of data) {
    if (!isEntry(item)) continue;
    out.push({ at: item.at, kind: item.kind, level: item.level, label: visible(item.label, { max: HISTORY_LABEL_MAX, oneLine: true }) });
    if (out.length >= max) break;
  }
  return out;
}

/** Text form for storage. */
export function serializeHistory(list: readonly HistoryEntry[]): string {
  return JSON.stringify(list.slice(0, HISTORY_MAX));
}
