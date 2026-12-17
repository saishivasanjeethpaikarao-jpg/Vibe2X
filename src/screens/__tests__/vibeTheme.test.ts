import { describe, expect, it } from 'vitest';
import { VIBE_PALETTES } from '../../constants/vibeTheme';

function luminance(hex: string) {
  const values = hex.slice(1).match(/../g)?.map((v) => parseInt(v, 16) / 255) ?? [];
  const linear = values.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('review palette variants', () => {
  it('uses the requested brand colors unchanged', () => {
    expect(VIBE_PALETTES.sunshine.accent).toBe('#FFC328');
    expect(VIBE_PALETTES.sunshine.background).toBe('#1C1C20');
    expect(VIBE_PALETTES.sunshine.textPrimary).toBe('#F2F2F1');

    expect(VIBE_PALETTES['acid-cobalt'].background).toBe('#030407');
    expect(VIBE_PALETTES['acid-cobalt'].accent).toBe('#DAFF24');
    expect(VIBE_PALETTES['acid-cobalt'].chipFill).toBe('#1558CB');

    expect(VIBE_PALETTES['signal-red'].background).toBe('#2A2A2A');
    expect(VIBE_PALETTES['signal-red'].textSecondary).toBe('#C0C0C0');
    expect(VIBE_PALETTES['signal-red'].accent).toBe('#E31000');
  });

  it('keeps both text colors at or above 4.5:1 on their own background and cards', () => {
    for (const palette of Object.values(VIBE_PALETTES)) {
      for (const foreground of [palette.textPrimary, palette.textSecondary]) {
        expect(contrast(foreground, palette.background)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(foreground, palette.card)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps the accent and the one secondary color at or above 3:1, except the reported signal red case', () => {
    const { sunshine, 'acid-cobalt': cobalt } = VIBE_PALETTES;
    expect(contrast(sunshine.accent, sunshine.background)).toBeGreaterThanOrEqual(3);
    expect(contrast(sunshine.accent, sunshine.card)).toBeGreaterThanOrEqual(3);
    expect(contrast(cobalt.accent, cobalt.background)).toBeGreaterThanOrEqual(3);
    expect(contrast(cobalt.accent, cobalt.card)).toBeGreaterThanOrEqual(3);
    expect(contrast(cobalt.chipFill, cobalt.background)).toBeGreaterThanOrEqual(3);
    expect(contrast(cobalt.chipText, cobalt.chipFill)).toBeGreaterThanOrEqual(4.5);

    // Signal Red is used exactly as supplied. On charcoal it measures under 3:1,
    // so this pins the measured value instead of quietly lightening the brand color.
    const red = VIBE_PALETTES['signal-red'];
    expect(contrast(red.accent, red.background)).toBeCloseTo(2.97, 2);
    expect(contrast(red.accent, red.card)).toBeCloseTo(2.61, 2);
  });
});
