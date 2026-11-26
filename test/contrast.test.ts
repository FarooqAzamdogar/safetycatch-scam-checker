// Copyright 2026 The ActionGuard Authors
// SPDX-License-Identifier: Apache-2.0

// Accessibility guard: every text/background colour pair of the style sheet
// must meet WCAG AA contrast (4.5:1) in the light and in the dark theme.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'app', 'styles.css'), 'utf8');

function tokens(block: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of block.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out.set(m[1] as string, m[2] as string);
  return out;
}

const lightBlock = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const darkBlock = /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const light = tokens(lightBlock);
const dark = new Map([...light, ...tokens(darkBlock)]);

function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** [text colour, background colour] pairs used by the style sheet. */
const PAIRS: readonly (readonly [string, string])[] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['brand', 'bg'],
  ['brand', 'surface'],
  ['on-brand', 'brand'],
  ['on-danger', 'danger'],
  ['danger', 'surface'],
  ['bg', 'text'],
  ['safe-fg', 'safe-bg'],
  ['low-fg', 'low-bg'],
  ['medium-fg', 'medium-bg'],
  ['high-fg', 'high-bg'],
  ['critical-fg', 'critical-bg'],
  ['unknown-fg', 'unknown-bg'],
];

describe('colour contrast (WCAG AA)', () => {
  test('both themes define every colour', () => {
    assert.ok(light.size >= 20, `light theme has ${light.size} colours`);
    assert.ok(tokens(darkBlock).size >= 20, 'the dark theme overrides the colours');
    for (const [fg, bg] of PAIRS) {
      assert.ok(light.has(fg) && light.has(bg), `${fg}/${bg}`);
    }
  });

  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    test(`${name} theme: every text/background pair is at least 4.5:1`, () => {
      for (const [fg, bg] of PAIRS) {
        const ratio = contrast(theme.get(fg) as string, theme.get(bg) as string);
        assert.ok(ratio >= 4.5, `${name}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
      }
    });
  }

  test('the focus ring is clearly visible on the page background (3:1)', () => {
    assert.ok(contrast(light.get('focus') as string, light.get('bg') as string) >= 3);
    assert.ok(contrast(dark.get('focus') as string, dark.get('bg') as string) >= 3);
  });
});
