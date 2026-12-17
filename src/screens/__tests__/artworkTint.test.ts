import { describe, expect, it } from 'vitest';
import { compositeOver, hslToHex, rgbToHsl, TINT_LIGHTNESS, TINT_OPACITY, tintFromArtwork } from '../../theme/artworkTint';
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

describe('artwork tint', () => {
  it('refuses to invent a hue for missing or greyscale artwork', () => {
    expect(tintFromArtwork(null)).toBeNull();
    expect(tintFromArtwork({ r: 128, g: 128, b: 128 })).toBeNull();
    expect(tintFromArtwork({ r: 250, g: 249, b: 248 })).toBeNull();
  });

  it('keeps the hue but pins lightness, so a bright cover cannot brighten the screen', () => {
    const bright = tintFromArtwork({ r: 250, g: 60, b: 40 });
    const dark = tintFromArtwork({ r: 90, g: 20, b: 12 });
    expect(bright).not.toBeNull();
    expect(dark).not.toBeNull();
    for (const tint of [bright, dark]) {
      const { l } = rgbToHsl({ r: parseInt(tint!.slice(1, 3), 16), g: parseInt(tint!.slice(3, 5), 16), b: parseInt(tint!.slice(5, 7), 16) });
      expect(l).toBeCloseTo(TINT_LIGHTNESS, 1);
    }
    // Same hue family, so both covers read as the same colour on screen.
    expect(bright!.slice(1, 3)).toBe(dark!.slice(1, 3));
  });

  it('holds text contrast for the brightest tint the rules allow', () => {
    const ground = VIBE_PALETTES['acid-cobalt'].background;
    let worst = 99;
    for (let hue = 0; hue < 360; hue += 5) {
      const composite = compositeOver(hslToHex(hue, 0.72, TINT_LIGHTNESS), ground);
      worst = Math.min(worst, contrast(VIBE_PALETTES['acid-cobalt'].textSecondary, composite));
    }
    expect(TINT_OPACITY).toBeLessThanOrEqual(0.229);
    expect(worst).toBeGreaterThanOrEqual(4.5);
  });
});
