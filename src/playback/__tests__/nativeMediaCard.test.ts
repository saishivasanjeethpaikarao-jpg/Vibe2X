import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cardIsInSync,
  mediaCardState,
  publishNativeCard,
  registerMediaCardApi,
  registerNativeCardFailureHandler,
  setNativeMediaCardEnabled,
  trackCardSource,
} from '../nativeMediaCard';

const publish = vi.fn(() => true);
const clear = vi.fn(() => true);
const state = vi.fn(() => ({ running: true, playing: true, positionMs: 1000, hasSession: true }));

beforeEach(() => {
  publish.mockClear();
  clear.mockClear();
  state.mockClear();
  registerMediaCardApi(null);
  setNativeMediaCardEnabled(false);
});

describe('the card switch', () => {
  it('publishes nothing until the switch is on', () => {
    registerMediaCardApi({ isAvailable: () => true, publish, clear, state });
    expect(publishNativeCard({ title: 'A', playing: true, hasNext: false, hasPrevious: false })).toBe(false);
    expect(publish).not.toHaveBeenCalled();
  });

  it('publishes nothing when the binary has no module, even with the switch on', () => {
    setNativeMediaCardEnabled(true);
    expect(publishNativeCard({ title: 'A', playing: true, hasNext: false, hasPrevious: false })).toBe(false);
    expect(publish).not.toHaveBeenCalled();
  });

  it('publishes once the switch is on and the module is there', () => {
    registerMediaCardApi({ isAvailable: () => true, publish, clear, state });
    setNativeMediaCardEnabled(true);
    expect(publishNativeCard({ title: 'A', playing: true, hasNext: true, hasPrevious: false })).toBe(true);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('takes the card down when the switch goes off, so no stale card is left behind', () => {
    registerMediaCardApi({ isAvailable: () => true, publish, clear, state });
    setNativeMediaCardEnabled(true);
    setNativeMediaCardEnabled(false);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('clears the card when nothing is playing', () => {
    registerMediaCardApi({ isAvailable: () => true, publish, clear, state });
    setNativeMediaCardEnabled(true);
    expect(publishNativeCard(null)).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe('the state the card shows', () => {
  it('converts the app seconds into the system milliseconds', () => {
    const card = mediaCardState({ title: 'A', artist: 'B', playing: true, position: 12.5, duration: 240, hasNext: false, hasPrevious: false });
    expect(card.positionMs).toBe(12500);
    expect(card.durationMs).toBe(240000);
  });

  it('never sends a negative or NaN position', () => {
    const card = mediaCardState({ title: 'A', playing: false, position: Number.NaN, duration: -3, hasNext: false, hasPrevious: false });
    expect(card.positionMs).toBe(0);
    expect(card.durationMs).toBe(0);
  });

  it('builds from a track, with the artist and album the row shows', () => {
    const source = trackCardSource(
      { id: 't1', sourceId: 't1', provider: 'youtube', title: 'Kanna', artist: { id: 'a', name: 'Sai' }, album: 'Bison', albumImageUrl: 'https://x/y.jpg', duration: 198 } as never,
      { isPlaying: true, position: 5, duration: 0 },
      { hasNext: true, hasPrevious: false }
    );
    expect(source).toMatchObject({ title: 'Kanna', artist: 'Sai', album: 'Bison', duration: 198, hasNext: true });
  });

  it('has no source when there is no track', () => {
    expect(trackCardSource(null, { isPlaying: false, position: 0, duration: 0 }, { hasNext: false, hasPrevious: false })).toBeNull();
  });
});

describe('whether the card agrees with the app', () => {
  it('is false when nothing is registered', () => {
    expect(cardIsInSync(mediaCardState({ title: 'A', playing: true, hasNext: false, hasPrevious: false }))).toBe(false);
  });

  it('is true when the card reports the same playing state and a close position', () => {
    registerMediaCardApi({ isAvailable: () => true, publish, clear, state });
    const expected = mediaCardState({ title: 'A', playing: true, position: 1, hasNext: false, hasPrevious: false });
    expect(cardIsInSync(expected)).toBe(true);
  });
});

describe('when the native card fails', () => {
  it('turns the switch off, keeps the old card, and remembers why', async () => {
    const { getNativeCardFailure } = await import('../nativeMediaCard');
    const persistOff = vi.fn();

    registerNativeCardFailureHandler(persistOff);
    registerMediaCardApi({
      isAvailable: () => true,
      publish: () => { throw new Error('service could not start'); },
      clear,
      state,
    });
    setNativeMediaCardEnabled(true);

    expect(publishNativeCard({ title: 'A', playing: true, hasNext: false, hasPrevious: false })).toBe(false);
    expect(getNativeCardFailure()).toMatch(/service could not start/);
    expect(persistOff).toHaveBeenCalledTimes(1);
    // And it stays off: a second publish does not try again.
    clear.mockClear();
    expect(publishNativeCard({ title: 'A', playing: true, hasNext: false, hasPrevious: false })).toBe(false);
    expect(clear).not.toHaveBeenCalled();
    registerNativeCardFailureHandler(null);
  });
});

describe('turning the card back on', () => {
  it('forgets the reason it turned itself off', async () => {
    const { getNativeCardFailure } = await import('../nativeMediaCard');
    registerMediaCardApi({ isAvailable: () => true, publish: () => false, clear, state });
    setNativeMediaCardEnabled(true);
    publishNativeCard({ title: 'A', playing: true, hasNext: false, hasPrevious: false });
    expect(getNativeCardFailure()).not.toBeNull();
    setNativeMediaCardEnabled(false);
    setNativeMediaCardEnabled(true);
    expect(getNativeCardFailure()).toBeNull();
  });
});

describe('which song the card is showing', () => {
  it('carries the song identity, so the card can tell one song from the next', () => {
    const card = mediaCardState({ mediaId: 'youtube:abc', title: 'A', playing: true, hasNext: false, hasPrevious: false });
    expect(card.mediaId).toBe('youtube:abc');
  });

  it('takes that identity from the track itself', () => {
    const track = {
      id: 'youtube:abc', provider: 'youtube' as const, sourceId: 'abc', title: 'A',
      artist: { id: 'a', name: 'Artist' }, albumImageUrl: '/a.jpg', duration: 200,
    };
    const source = trackCardSource(track, { isPlaying: true, position: 3, duration: 200 }, { hasNext: false, hasPrevious: false });
    expect(source?.mediaId).toBe('youtube:abc');
  });
});
