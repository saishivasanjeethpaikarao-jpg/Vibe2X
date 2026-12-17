export const VIBE_ACCENTS = {
  violet: '#6C5CE7',
  amber: '#F0A03C',
  lime: '#C9F756',
  crimson: '#E5484D',
} as const;

const requested: string | undefined = process.env.EXPO_PUBLIC_VIBE_ACCENT;
export const vibeAccent = requested === 'amber' || requested === 'lime' || requested === 'crimson' ? VIBE_ACCENTS[requested] : VIBE_ACCENTS.violet;
