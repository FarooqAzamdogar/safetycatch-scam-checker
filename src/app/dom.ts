// Copyright 2026 The SafetyCatch Authors
// SPDX-License-Identifier: Apache-2.0

// Tiny DOM helpers. The whole interface is built with createElement and
// textContent: shared text, links and QR payloads are hostile input and must
// never be parsed as HTML. There is no innerHTML anywhere in this app.

export type Child = Node | string | null | undefined | false;

export interface Props {
  class?: string;
  id?: string;
  /** Plain text content (set with textContent). */
  text?: string;
  /** Extra attributes. Event-handler attributes and `style` are refused. */
  attrs?: Readonly<Record<string, string | boolean | undefined>>;
  onClick?: (event: MouseEvent) => void;
}

/** Create an element. Text children become text nodes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    if (props.class) el.className = props.class;
    if (props.id) el.id = props.id;
    if (props.text !== undefined) el.textContent = props.text;
    if (props.attrs) {
      for (const [name, value] of Object.entries(props.attrs)) {
        const lower = name.toLowerCase();
        if (value === undefined || value === false || lower.startsWith('on') || lower === 'style' || lower === 'srcdoc') continue;
        el.setAttribute(name, value === true ? '' : value);
      }
    }
    if (props.onClick) el.addEventListener('click', props.onClick as EventListener);
  }
  append(el, ...children);
  return el;
}

/** Append children; strings become text nodes. */
export function append(parent: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}

/** Remove every child of a node. */
export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** A button with an optional icon in front of its label. */
export function button(label: string, variant: string, onClick: (event: MouseEvent) => void, icon?: IconName, attrs?: Props['attrs']): HTMLButtonElement {
  return h('button', { class: `button ${variant}`, attrs: { type: 'button', ...attrs }, onClick }, icon ? svgIcon(icon) : null, h('span', { text: label }));
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const CIRCLE = 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z';
const OCTAGON = 'M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z';

/** Icon outlines (24x24, drawn with strokes in the current text colour). */
const ICONS = {
  // Verdict icons: a different SHAPE per level, so colour is never the only signal.
  safe: [CIRCLE, 'M7.5 12.5l3 3l6-6.5'],
  low: [CIRCLE, 'M12 11v5.5', 'M12 7.6v.1'],
  medium: ['M12 3.5l9.5 16.5h-19z', 'M12 9.5v5', 'M12 17.2v.1'],
  high: [OCTAGON, 'M12 7.5v6', 'M12 16.6v.1'],
  critical: [OCTAGON, 'M8.8 8.8l6.4 6.4', 'M15.2 8.8l-6.4 6.4'],
  unknown: [CIRCLE, 'M9.6 9.3a2.5 2.5 0 1 1 3.7 2.2c-.8.5-1.3 1-1.3 2', 'M12 16.8v.1'],
  // Interface icons.
  message: ['M4 5h16v11H10l-5 4v-4H4z', 'M8 9h8', 'M8 12h5'],
  qr: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2.5v2.5H14z', 'M19.5 14v2.5', 'M14 20h2.5', 'M19.5 19.5v.5'],
  more: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  paste: ['M9 4h6v3H9z', 'M9 5.5H6v15h12v-15h-3', 'M9 12h6', 'M9 16h4'],
  camera: ['M4 8h3.5L9 6h6l1.5 2H20v11H4z', 'M12 10.5a3 3 0 1 0 0 6a3 3 0 0 0 0-6z'],
  picture: ['M4 5h16v14H4z', 'M4 16l4.5-4.5l3.5 3.5l3-3l5 5', 'M8.5 8.7v.1'],
  share: ['M12 15V4', 'M8 8l4-4l4 4', 'M5 12v8h14v-8'],
  open: ['M14 5h5v5', 'M19 5l-8 8', 'M11 7H5v12h12v-6'],
  light: ['M9 3h6v4l-1.5 2.5V21h-3V9.5L9 7z', 'M12 12v2'],
  copy: ['M9 9h10v11H9z', 'M5 15V4h10'],
  back: ['M10 6l-6 6l6 6', 'M4 12h16'],
  stop: ['M6 6h12v12H6z'],
} as const;

export type IconName = keyof typeof ICONS;

/** Build an inline SVG icon. Decorative: hidden from screen readers (the text next to it says the same). */
export function svgIcon(name: IconName, className = 'icon'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}
