// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// What SafetyCatch is willing to open, and how much friction it puts in the way.
//
// Rules:
// - Nothing is ever opened automatically. Opening always starts with a tap.
// - Only an allowlist of schemes can be opened at all. `javascript:`, `data:`,
//   `file:`, `intent:` and every unknown scheme can never be opened.
// - The riskier the verdict, the more deliberate the step: a plain tap, a
//   confirmation, or a tick box plus a short wait ("escape hatch with friction").

import type { RiskLevel } from 'safetycatch-engine';

/** The level shown to the person; `unknown` means the check could not finish. */
export type DisplayLevel = RiskLevel | 'unknown';

/**
 * - `tap`: one tap on a clearly labelled button opens it.
 * - `confirm`: a dialog shows the destination and asks again.
 * - `deliberate`: a dialog where the person must tick "I understand" and wait a few seconds.
 */
export type Friction = 'tap' | 'confirm' | 'deliberate';

/** Something the person may choose to open. */
export interface OpenAction {
  /** Normalised address that will be opened. */
  href: string;
  /** `web` opens in the browser; `app` hands over to another app (phone, payment app...). */
  target: 'web' | 'app';
  friction: Friction;
}

/** Schemes that open in the browser. */
export const WEB_SCHEMES: readonly string[] = ['http', 'https'];
/** App schemes that may be handed to another app. Deliberately short. */
export const APP_SCHEMES: readonly string[] = ['tel', 'sms', 'mailto', 'geo', 'upi'];
/** Seconds the "Open anyway" button stays locked after the box is ticked. */
export const DELIBERATE_WAIT_SECONDS = 5;

/**
 * How worrying a verdict is, for comparing two results. "Could not check"
 * ranks above low (it is never treated as fine) and below medium.
 */
export function severityRank(level: DisplayLevel): number {
  return ['safe', 'low', 'unknown', 'medium', 'high', 'critical'].indexOf(level);
}

/** Friction for a web link at a given verdict level. */
export function frictionFor(level: DisplayLevel): Friction {
  if (level === 'high' || level === 'critical') return 'deliberate';
  if (level === 'medium' || level === 'unknown') return 'confirm';
  return 'tap';
}

/**
 * Parse an address and say whether it may be opened and where.
 * Returns the normalised address, never the raw input.
 */
export function openTarget(address: string | null | undefined): { href: string; target: 'web' | 'app' } | null {
  if (typeof address !== 'string' || address.length === 0 || address.length > 8192) return null;
  let u: URL;
  try {
    u = new URL(address);
  } catch {
    return null;
  }
  const scheme = u.protocol.slice(0, -1).toLowerCase();
  if (WEB_SCHEMES.includes(scheme)) return u.hostname.length > 0 ? { href: u.href, target: 'web' } : null;
  if (APP_SCHEMES.includes(scheme)) return { href: u.href, target: 'app' };
  return null;
}

/**
 * Decide whether an address may be opened and with how much friction.
 * @param never  set for payloads that must not be opened from here at all
 *               (for example "link a device" codes)
 */
export function openActionFor(address: string | null | undefined, level: DisplayLevel, never = false): OpenAction | null {
  if (never) return null;
  const target = openTarget(address);
  if (!target) return null;
  let friction = frictionFor(level);
  // Handing over to another app (a call, a payment) always asks first.
  if (target.target === 'app' && friction === 'tap') friction = 'confirm';
  return { ...target, friction };
}
