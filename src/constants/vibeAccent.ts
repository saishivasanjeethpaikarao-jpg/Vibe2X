export const VIBE_ACCENTS = {
  acid: '#DAFF24',
  violet: '#6C5CE7',
  amber: '#F0A03C',
  crimson: '#E5484D',
} as const;

const requested: string | undefined = process.env.EXPO_PUBLIC_VIBE_ACCENT;
export const vibeAccent = requested === 'amber' || requested === 'violet' || requested === 'crimson' ? VIBE_ACCENTS[requested] : VIBE_ACCENTS.acid;
