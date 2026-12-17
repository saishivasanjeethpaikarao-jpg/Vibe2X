import { Easing } from 'react-native-reanimated';
import { vibeAccent } from './vibeAccent';
import { vibePalette } from './vibeTheme';

/** Flat neutral base: no gradients, color comes from artwork plus one accent. */
const BASE = {
  background: '#0B0B0C',
  card: '#151517',
  raised: '#191919',
  selected: '#242424',
  textPrimary: '#F4F2EF',
  textSecondary: '#8B8B90',
  textInverse: '#0B0B0C',
  accent: vibeAccent,
  chipFill: '#F4F2EF',
  chipText: '#0B0B0C',
  borderSignal: '#414141',
} as const;

/** A review variant replaces the whole surface, never a single token. */
const palette = vibePalette ?? BASE;

/** Liquid Vibe semantic tokens. */
export const THEME = {
  background: {
    primary: palette.background,
    elevated: palette.card,
    amoled: '#000000',
    scrim: 'rgba(0, 0, 0, 0.78)',
  },
  surface: {
    glass: palette.card,
    glassStrong: palette.card,
    raised: palette.card,
    interactive: palette.raised,
    selected: palette.selected,
    signal: palette.card,
  },
  border: {
    glass: 'rgba(255, 255, 255, 0.09)',
    subtle: 'rgba(255, 255, 255, 0.06)',
    focus: '#A4A4A4',
    signal: palette.borderSignal,
  },
  text: {
    primary: palette.textPrimary,
    secondary: palette.textSecondary,
    disabled: palette.textSecondary,
    inverse: palette.textInverse,
  },
  accent: {
    action: palette.accent,
    primary: palette.textPrimary,
    secondary: palette.textPrimary,
    ionLight: palette.textPrimary,
    softPrimary: palette.raised,
    softSecondary: palette.selected,
    danger: palette.textPrimary,
    softDanger: palette.raised,
    chipFill: palette.chipFill,
    chipText: palette.chipText,
  },
  player: {
    progressTrack: 'rgba(248, 248, 248, 0.24)',
    progressFill: palette.textPrimary,
  },
} as const;

export const MOTION = {
  duration: { fast: 150, standard: 220, sheet: 300, launchFirst: 1400, launchRepeat: 520 },
  easing: {
    out: Easing.bezier(0.22, 1, 0.36, 1),
    standard: Easing.bezier(0.4, 0, 0.2, 1),
  },
  pressScale: 0.975,
} as const;

export const TYPE = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: '700' as const },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' as const },
  section: { fontSize: 18, lineHeight: 24, fontWeight: '600' as const },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
} as const;

/** Compatibility aliases for existing screens during phased migration. */
export const COLORS = {
  background: THEME.background.primary,
  surface: THEME.background.elevated,
  surfaceLight: THEME.surface.interactive,
  glass: THEME.surface.glass,
  surfaceRaised: THEME.surface.raised,
  hairline: THEME.border.subtle,
  glassBorder: THEME.border.glass,
  text: {
    primary: THEME.text.primary,
    secondary: THEME.text.secondary,
    muted: THEME.text.disabled,
  },
  accent: {
    magenta: THEME.accent.secondary,
    magentaGlow: THEME.accent.softSecondary,
    violet: THEME.accent.primary,
    violetGlow: THEME.accent.softPrimary,
    red: THEME.accent.danger,
    redGlow: THEME.accent.softDanger,
  },
  player: THEME.player,
} as const;

export const SIZES = {
  /**
   * Clearance a scrolling screen must leave at the bottom so the last row is
   * never trapped under the tab bar + mini player.
   */
  bottomInset: 158,
  miniPlayerGap: 8,
  miniPlayerClearance: 84,
  touchTarget: 48,
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 64,
  radius: {
    sm: 10,
    md: 16,
    lg: 24,
    pill: 999,
  }
};

export const FONTS = {
  regular: 'System',
  medium: 'System',
  bold: 'System',
};

export const SHADOWS = {
  floating: {
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 12,
    },
    shadowOpacity: 0.34,
    shadowRadius: 22,
    elevation: 12,
  },
  ambient: {
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.24,
    shadowRadius: 14,
    elevation: 5,
  },
  glass: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.34,
    shadowRadius: 22,
    elevation: 12,
  },
};
