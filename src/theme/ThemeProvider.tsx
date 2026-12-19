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
    return {
      ...DEFAULT_THEME,
      accentName,
      accent: VIBE_ACCENTS[accentName] ?? DEFAULT_THEME.accent,
      amoled,
      dynamicColour: settings.dynamicColour === true,
      background: amoled ? '#000000' : DEFAULT_THEME.background,
      surface: amoled ? '#0A0A0A' : DEFAULT_THEME.surface,
    };
  }, [settings.accentName, settings.amoledBlack, settings.dynamicColour]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

/** The accent a screen should paint with, honouring dynamic colour when it has a cover colour. */
export function accentFor(theme: AppTheme, artworkTint: string | null): string {
  return theme.dynamicColour && artworkTint ? artworkTint : theme.accent;
}
