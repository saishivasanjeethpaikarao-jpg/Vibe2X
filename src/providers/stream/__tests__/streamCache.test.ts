import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../../../../modules/note-native', () => ({
  resolveYouTubeStream: vi.fn(),
  isNoteNativeAvailable: () => false,
  getPlatformInfo: () => null,
}));

import { StreamResolverChain } from '../StreamResolver';
import { PRELOAD_FRESH_MS } from '../freshness';
import { Track } from '../../../core/types';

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

function countingChain(): { chain: StreamResolverChain; calls: () => number } {
  const chain = new StreamResolverChain();
  let calls = 0;
  chain.use({
    id: 'stub',
    canHandle: () => true,
    resolve: async () => {
      calls += 1;
      return { url: `stream-${calls}`, expiresAt: Date.now() + 4 * 60 * 60 * 1000, resolvedBy: 'stub' };
    },
  });
  return { chain, calls: () => calls };
}

describe('stream cache freshness', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T20:00:00Z'));
  });

  it('serves a URL it resolved a moment ago without asking again', async () => {
    const { chain, calls } = countingChain();
    const song = track('a');

    expect((await chain.resolve(song)).url).toBe('stream-1');
    expect(chain.peek(song)?.url).toBe('stream-1');
    expect((await chain.resolve(song)).url).toBe('stream-1');
    expect(calls()).toBe(1);
  });

  it('refuses a cached URL once it is older than the window, and resolves again', async () => {
    const { chain, calls } = countingChain();
    const song = track('a');

    await chain.resolve(song);
    vi.advanceTimersByTime(PRELOAD_FRESH_MS + 1);

    expect(chain.peek(song)).toBeUndefined();
    expect((await chain.resolve(song)).url).toBe('stream-2');
    expect(calls()).toBe(2);
  });

  it('drops every cached URL when the phone changes network', async () => {
    const { chain } = countingChain();
    const song = track('a');

    chain.setNetworkIdentity('WIFI:10.0.0.4');
    await chain.resolve(song);
    expect(chain.peek(song)).toBeDefined();

    chain.setNetworkIdentity('CELLULAR:10.9.9.9');
    expect(chain.peek(song)).toBeUndefined();
  });

  it('keeps the cache when the same network is reported again, or when it is unknown', async () => {
    const { chain } = countingChain();
    const song = track('a');

    chain.setNetworkIdentity('WIFI:10.0.0.4');
    await chain.resolve(song);

    chain.setNetworkIdentity('WIFI:10.0.0.4');
    expect(chain.peek(song)).toBeDefined();

    chain.setNetworkIdentity(null);
    expect(chain.peek(song)).toBeDefined();
  });

  it('reports the age of what it has cached', async () => {
    const { chain } = countingChain();
    const song = track('a');

    expect(chain.ageMs(song)).toBeNull();
    await chain.resolve(song);
    vi.advanceTimersByTime(10_000);
    expect(chain.ageMs(song)).toBe(10_000);
  });
});
