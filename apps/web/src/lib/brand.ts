import type { CSSProperties } from 'react';

/** i-jobs indigo, for communities that haven't chosen a colour. */
export const DEFAULT_ACCENT = '#4546c6';

type RGB = [number, number, number];
const hexToRgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const rgbToHex = (c: RGB) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: string, b: string, t: number) => {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
};
const luminance = (h: string) => {
  const [r, g, b] = hexToRgb(h).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast ratio between two colours. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export const validAccent = (hex: string | null | undefined) => (hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null);

/**
 * A community's colour as CSS variables, adjusted so text stays readable whatever the owner picks:
 *   --space        the colour itself (bands, buttons)
 *   --space-on     text on top of it (white or near-black)
 *   --space-text   the colour darkened until it reads on white (links, labels)
 *   --space-tint / --space-tint-2   pale washes for backgrounds
 */
export function brandTokens(hex: string | null | undefined): CSSProperties & Record<string, string> {
  const base = validAccent(hex) ?? DEFAULT_ACCENT;
  const on = contrast(base, '#ffffff') >= 4.5 ? '#ffffff' : contrast(base, '#16161d') >= contrast(base, '#ffffff') ? '#16161d' : '#ffffff';
  let text = base;
  for (let i = 0; i < 12 && contrast(text, '#ffffff') < 4.5; i++) text = mix(text, '#000000', 0.12);
  return {
    '--space': base,
    '--space-on': on,
    '--space-text': text,
    '--space-tint': mix(base, '#ffffff', 0.92),
    '--space-tint-2': mix(base, '#ffffff', 0.82),
    '--space-deep': mix(base, '#0b0b12', 0.55),
  };
}

/** Advice for the Studio's colour picker. */
export function accentAdvice(hex: string): string | null {
  const c = validAccent(hex);
  if (!c) return 'Use a colour like #0E7C66.';
  const onWhite = contrast(c, '#ffffff');
  if (onWhite < 1.6) return 'This colour is very pale, so it won’t stand out. Links and labels will use a darker shade of it.';
  if (onWhite < 3) return 'Light colour: buttons will use dark text, and links a darker shade, so everything stays readable.';
  return null;
}

/** "Lagos Tech Hustlers" → "LT". */
export const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'IJ';
