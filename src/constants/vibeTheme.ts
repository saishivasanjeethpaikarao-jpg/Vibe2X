/**
 * Full-surface palette variants for the accent review.
 *
 * The base app keeps the flat neutral palette in theme.ts. A variant is opt-in
 * at build time with EXPO_PUBLIC_VIBE_THEME so the same screens can be compared
 * side by side without mixing accents between variants.
 */
export type VibeThemeName = 'sunshine' | 'acid-cobalt' | 'signal-red';

export type VibePalette = {
  name: VibeThemeName;
  background: string;
  card: string;
  raised: string;
  selected: string;
  textPrimary: string;
  textSecondary: string;
  textInverse: string;
  accent: string;
  /** Fill of the single selected chip. Only acid-cobalt sets a second color. */
  chipFill: string;
  chipText: string;
  borderSignal: string;
};

const INVERSE = '#0B0B0C';

export const VIBE_PALETTES: Record<VibeThemeName, VibePalette> = {
  // A. "Turn Ideas Into Impact": graphite with Sunshine Yellow.
  sunshine: {
    name: 'sunshine',
    background: '#1C1C20',
    card: '#26262C',
    raised: '#2C2C33',
    selected: '#3A3A42',
    textPrimary: '#F2F2F1',
    textSecondary: '#A9A9B0',
    textInverse: INVERSE,
    accent: '#FFC328',
    chipFill: '#F2F2F1',
    chipText: INVERSE,
    borderSignal: '#45454D',
  },
  // B. "Feel Every Moment": near-black with Acid Lime, Cobalt on one element only.
  'acid-cobalt': {
    name: 'acid-cobalt',
    background: '#030407',
    card: '#0C0D13',
    raised: '#14151C',
    selected: '#1E2029',
    textPrimary: '#F4F4F5',
    textSecondary: '#8E8E96',
    textInverse: INVERSE,
    accent: '#DAFF24',
    chipFill: '#1558CB',
    chipText: '#F4F4F5',
    borderSignal: '#2A2C36',
  },
  // C. "Charcoal, Silver & Signal Red".
  'signal-red': {
    name: 'signal-red',
    background: '#2A2A2A',
    card: '#333333',
    raised: '#3A3A3A',
    selected: '#454545',
    textPrimary: '#F5F5F5',
    textSecondary: '#C0C0C0',
    textInverse: INVERSE,
    accent: '#E31000',
    chipFill: '#F5F5F5',
    chipText: INVERSE,
    borderSignal: '#4A4A4A',
  },
};

/**
 * Native builds pick a variant with EXPO_PUBLIC_VIBE_THEME. The web review
 * harness sets globalThis.__VIBE_THEME__ before the bundle runs, so one export
 * can show every variant without rebuilding.
 */
const runtimeName = typeof globalThis === 'object'
  ? (globalThis as { __VIBE_THEME__?: unknown }).__VIBE_THEME__
  : undefined;
const requested = (typeof runtimeName === 'string' ? runtimeName : process.env.EXPO_PUBLIC_VIBE_THEME) as VibeThemeName | undefined;

/** The chosen direction for this pass: Acid Lime with Cobalt on the selected chip. */
export const DEFAULT_THEME: VibeThemeName = 'acid-cobalt';

export const vibePalette: VibePalette =
  requested && requested in VIBE_PALETTES ? VIBE_PALETTES[requested] : VIBE_PALETTES[DEFAULT_THEME];
