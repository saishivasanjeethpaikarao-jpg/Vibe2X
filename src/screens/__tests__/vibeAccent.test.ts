import { describe, expect, it } from 'vitest';
import { VIBE_ACCENTS } from '../../constants/vibeAccent';

function luminance(hex: string) {
  const values = hex.slice(1).match(/../g)?.map((v) => parseInt(v, 16) / 255) ?? [];
  const linear = values.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

const contrast = (light: string, dark: string) => (luminance(light) + 0.05) / (luminance(dark) + 0.05);

describe('flat accent palette', () => {
  it('keeps every mark readable on black and the play glyph readable on its accent', () => {
    for (const accent of Object.values(VIBE_ACCENTS)) {
      // The accent is reserved for icons and button fills, never text.
      expect(contrast(accent, '#0B0B0C')).toBeGreaterThanOrEqual(3);
      expect(contrast(accent, '#151517')).toBeGreaterThanOrEqual(3);
    }
  });
  it('keeps both neutral text colors above 4.5:1 on the base and cards', () => {
    for (const foreground of ['#F4F2EF', '#8B8B90']) {
      for (const background of ['#0B0B0C', '#151517']) expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
