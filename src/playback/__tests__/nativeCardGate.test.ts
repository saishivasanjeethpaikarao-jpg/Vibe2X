import { describe, expect, it } from 'vitest';
import { nativeCardWanted } from '../nativeMediaCard';

describe('which card is in charge', () => {
  it('keeps the card on while the native player is playing, even when the card switch was saved off', () => {
    // This is the build 45 failure: the hook switched the card on because the
    // native player needs it, and then published nothing because the saved
    // switch said off. The card sat there empty while the audio played.
    expect(nativeCardWanted({ nativeMediaCard: false, nativePlayback: true }, null)).toBe(true);
  });

  it('turns the card off after it failed itself, so the old card runs', () => {
    expect(nativeCardWanted({ nativeMediaCard: false, nativePlayback: true }, 'The native card did not accept the song.')).toBe(false);
  });

  it('follows the card switch when the native player is not the one playing', () => {
    expect(nativeCardWanted({ nativeMediaCard: true, nativePlayback: false }, null)).toBe(true);
    expect(nativeCardWanted({ nativeMediaCard: false, nativePlayback: false }, null)).toBe(false);
  });
});
