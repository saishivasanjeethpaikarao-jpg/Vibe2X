import React, { createContext, useContext, useMemo } from 'react';
import { THEME } from '../constants/theme';
import { VIBE_ACCENTS } from '../constants/vibeAccent';
import { useLibrary } from '../hooks/useLibrary';

export type AccentName = keyof typeof VIBE_ACCENTS;

export type AppTheme = {
  /** Page ground. Pure black when AMOLED is on. */
  background: string;
  /** Cards, sheets and raised rows. */
  surface: string;
  accent: string;
  /** Fine controls: progress fill, switches, active icons, selection rings. */
  control: string;
  /** Fill of the selected chip. */
  chipFill: string;
  textPrimary: string;
  textSecondary: string;
  amoled: boolean;
  dynamicColour: boolean;
  accentName: AccentName;
};

/**
 * Defaults reproduce today's appearance exactly: the same tokens the screens
 * already use, so turning nothing on changes nothing.
 */
const DEFAULT_THEME: AppTheme = {
  background: THEME.background.primary,
  surface: THEME.background.elevated,
  accent: THEME.accent.action,
  control: THEME.text.primary,
  chipFill: THEME.accent.chipFill,
  textPrimary: THEME.text.primary,
  textSecondary: THEME.text.secondary,
  amoled: false,
  dynamicColour: false,
  accentName: 'acid',
};

const ThemeContext = createContext<AppTheme>(DEFAULT_THEME);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useLibrary();
  const value = useMemo<AppTheme>(() => {
    const accentName = (settings.accentName ?? 'acid') as AccentName;
    const amoled = settings.amoledBlack === true;
    const accent = VIBE_ACCENTS[accentName] ?? DEFAULT_THEME.accent;
    // Today's look is lime actions with white controls and a cobalt chip, so the
    // default accent keeps those; any other accent paints them in itself.
    const tuned = accentName !== 'acid';
    return {
      ...DEFAULT_THEME,
      accentName,
      accent,
      control: tuned ? accent : DEFAULT_THEME.control,
      chipFill: tuned ? accent : DEFAULT_THEME.chipFill,
      amoled,
      dynamicColour: settings.dynamicColour === true,
      background: amoled ? '#000000' : DEFAULT_THEME.background,
      surface: amoled ? '#0A0A0A' : DEFAULT_THEME.surface,
    };
  }, [settings.accentName, settings.amoledBlack, settings.dynamicColour]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

function channel(hex: string, index: number): number {
  return parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) || 0;
}

function relativeLuminance(hex: string): number {
  const linear = [0, 1, 2].map((i) => {
    const value = channel(hex, i) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

/**
 * Cover art can be almost black, and the play glyph on that button is white.
 * Lift a dark tint until it carries the glyph, so dynamic colour can never
 * produce a button nobody can read.
 */
export function readableAccent(hex: string, minimum = 0.32): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  let out = hex;
  for (let step = 0; step < 20 && relativeLuminance(out) < minimum; step += 1) {
    const lifted = [0, 1, 2].map((i) => {
      const value = channel(out, i);
      return Math.round(value + (255 - value) * 0.18).toString(16).padStart(2, '0');
    });
    out = '#' + lifted.join('');
  }
  return out;
}

/** Choose the higher-contrast foreground for an accent-filled action. */
export function accentInk(accent: string): '#000000' | '#FFFFFF' {
  return relativeLuminance(accent) >= Math.sqrt(1.05 * 0.05) - 0.05 ? '#000000' : '#FFFFFF';
}

/** The accent a screen should paint with, honouring dynamic colour when it has a cover colour. */
export function accentFor(theme: AppTheme, artworkTint: string | null): string {
  return theme.dynamicColour && artworkTint ? readableAccent(artworkTint) : theme.accent;
}

/** The control colour, which follows the cover too when dynamic colour is on. */
export function controlFor(theme: AppTheme, artworkTint: string | null): string {
  return theme.dynamicColour && artworkTint ? readableAccent(artworkTint) : theme.control;
}
