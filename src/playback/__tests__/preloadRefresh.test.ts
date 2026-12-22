import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../../../modules/note-native', () => ({
  resolveYouTubeStream: vi.fn(),
  isNoteNativeAvailable: () => false,
  getPlatformInfo: () => null,
}));
vi.stubGlobal('__DEV__', false);

import { preloader } from '../preload';
import { streamResolver } from '../../providers/stream/StreamResolver';
import { PRELOAD_FRESH_MS } from '../../providers/stream/freshness';
import { Track } from '../../core/types';

/**
 * Every resolve the preloader asks for, in order. One source for the whole file
 * because the resolver chain is a singleton: a second source registered later
 * would never be reached.
 */
const resolves: number[] = [];

streamResolver.use({
  id: 'preload-test',
  canHandle: () => true,
  resolve: async () => {
    resolves.push(Date.now());
    return { url: `stream-${resolves.length}`, expiresAt: Date.now() + 4 * 60 * 60 * 1000, resolvedBy: 'preload-test' };
  },
});

function track(id: string): Track {
  return {
    id,
    title: `Track ${id}`,
    artist: { id: `artist-${id}`, name: `Artist ${id}` },
    albumImageUrl: '',
    duration: 180,
    provider: 'youtube',
    sourceId: id,
  };
}

/** Let the promise chain behind a resolve finish before asserting on it. */
async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

describe('preload keeps the warm URL fresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T20:00:00Z'));
    preloader.cancel();
    preloader.setGate(async () => true);
    resolves.length = 0;
  });

  it('re-resolves the warm target before its URL ages out of the window', async () => {
    const song = track('warm-1');

    preloader.schedule(song);
    await flush();
    expect(resolves.length).toBe(1);

    // The re-warm lands just before the window closes.
    await vi.advanceTimersByTimeAsync(PRELOAD_FRESH_MS - 1_000);
    await flush();
    expect(resolves.length).toBe(2);
    // What it holds now is inside the window, so the song change can use it.
    expect(streamResolver.peek(song)).toBeDefined();
    expect(streamResolver.ageMs(song)).toBeLessThan(PRELOAD_FRESH_MS);
  });

  it('stops re-warming once the track is handed to the player', async () => {
    const song = track('warm-2');

    preloader.schedule(song);
    await flush();
    expect(resolves.length).toBe(1);

    preloader.adopt(song.id);
    await vi.advanceTimersByTimeAsync(PRELOAD_FRESH_MS * 3);
    await flush();
    expect(resolves.length).toBe(1);
  });

  it('does not spend data re-warming when the metered-data rule says no', async () => {
    preloader.setGate(async () => false);
    const song = track('warm-3');

    preloader.schedule(song);
    await flush();
    expect(resolves.length).toBe(1);

    await vi.advanceTimersByTimeAsync(PRELOAD_FRESH_MS * 3);
    await flush();
    expect(resolves.length).toBe(1);
  });

  it('cancels a pending re-warm when there is nothing to warm', async () => {
    const song = track('warm-4');

    preloader.schedule(song);
    await flush();
    preloader.schedule(null);
    await vi.advanceTimersByTimeAsync(PRELOAD_FRESH_MS * 3);
    await flush();
    expect(resolves.length).toBe(1);
  });
});
