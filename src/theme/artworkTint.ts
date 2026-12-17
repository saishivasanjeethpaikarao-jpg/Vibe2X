/**
 * One hue pulled from a track's artwork, held at a fixed lightness so the
 * screen's text contrast cannot break whatever the cover looks like.
 */
export type Rgb = { r: number; g: number; b: number };

/** How much of the tint sits over the ground. Fixed, so contrast is predictable. */
export const TINT_OPACITY = 0.22;
/** Lightness is fixed rather than derived, which is what keeps text legible. */
export const TINT_LIGHTNESS = 0.2;
const MIN_SATURATION = 0.18;
const SATURATION_RANGE = [0.45, 0.72] as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

export function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (value: number) => Math.round(clamp(value + m, 0, 1) * 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/**
 * Returns the tint for a sampled artwork colour, or null when the artwork
 * cannot give a usable hue (missing, greyscale, or too washed out).
 */
export function tintFromArtwork(rgb: Rgb | null): string | null {
  if (!rgb) return null;
  const { h, s } = rgbToHsl(rgb);
  if (s < MIN_SATURATION) return null;
  return hslToHex(h, clamp(s, SATURATION_RANGE[0], SATURATION_RANGE[1]), TINT_LIGHTNESS);
}

/** Average colour of a pixel buffer, ignoring fully transparent pixels. */
export function averagePixels(data: ArrayLike<number>): Rgb | null {
  let r = 0, g = 0, b = 0, count = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha < 16) continue;
    r += data[i]; g += data[i + 1]; b += data[i + 2]; count += 1;
  }
  if (!count) return null;
  return { r: r / count, g: g / count, b: b / count };
}

export function hexToRgb(hex: string): Rgb {
  const value = hex.replace('#', '');
  return { r: parseInt(value.slice(0, 2), 16), g: parseInt(value.slice(2, 4), 16), b: parseInt(value.slice(4, 6), 16) };
}

/** The flat colour a viewer actually sees: tint laid over the ground at TINT_OPACITY. */
export function compositeOver(tint: string, ground: string, opacity = TINT_OPACITY): string {
  const t = hexToRgb(tint), g = hexToRgb(ground);
  const mix = (a: number, b: number) => Math.round(a * opacity + b * (1 - opacity));
  return `#${[mix(t.r, g.r), mix(t.g, g.g), mix(t.b, g.b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
