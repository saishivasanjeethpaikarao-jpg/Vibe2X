import { describe, expect, it } from 'vitest';
import { chooseSmartContinue, learnTaste, mayStartSmartContinue, withLocalContinuation } from '../smartContinue';
import { Track } from '../../core/types';

function mockTrack(id: string, opts?: Partial<Track>): Track {
  return {
    id,
    title: `Track ${id}`,
    artist: { id: `artist-${id}`, name: opts?.artist?.name ?? `Artist ${id}` },
    albumImageUrl: '',
    duration: 180,
    provider: 'youtube' as const,
    sourceId: id,
    ...opts,
  };
}

describe('chooseSmartContinue', () => {
  it('only enables continuation at a completed, empty, allowed queue boundary', () => {
    const ready = { trackCompleted: true, hasUpcoming: false, enabled: true, sleepTimerExpired: false };
    expect(mayStartSmartContinue(ready)).toBe(true);
    expect(mayStartSmartContinue({ ...ready, trackCompleted: false })).toBe(false);
    expect(mayStartSmartContinue({ ...ready, hasUpcoming: true })).toBe(false);
    expect(mayStartSmartContinue({ ...ready, enabled: false })).toBe(false);
    expect(mayStartSmartContinue({ ...ready, sleepTimerExpired: true })).toBe(false);
  });
  it('returns auto-suggested tracks', () => {
    const current = mockTrack('A');
    const listens = [{ track: mockTrack('B'), playedAt: 100 }];
    const result = chooseSmartContinue(current, listens, [], new Set());

    expect(result.length).toBe(1);
    expect(result[0].isAutoSuggested).toBe(true);
    expect(result[0].id).toBe('B');
  });

  it('excludes current song', () => {
    const current = mockTrack('A');
    const listens = [
      { track: mockTrack('A'), playedAt: 100 },
      { track: mockTrack('B'), playedAt: 101 },
    ];
    const result = chooseSmartContinue(current, listens, [], new Set());

    expect(result.map(t => t.id)).not.toContain('A');
    expect(result.map(t => t.id)).toContain('B');
  });

  it('excludes tracks in excludedIds set', () => {
    const current = mockTrack('A');
    const listens = [
      { track: mockTrack('B'), playedAt: 100 },
      { track: mockTrack('C'), playedAt: 101 },
    ];
    const excludedIds = new Set(['B']);
    const result = chooseSmartContinue(current, listens, [], excludedIds);

    expect(result.map(t => t.id)).toEqual(['C']);
  });

  it('scores artist matches higher', () => {
    const current = mockTrack('A', { artist: { id: 'artist-1', name: 'The Beatles' } });
    const listens = [
      { track: mockTrack('B', { artist: { id: 'artist-2', name: 'The Rolling Stones' } }), playedAt: 101 },
      { track: mockTrack('C', { artist: { id: 'artist-1', name: 'The Beatles' } }), playedAt: 100 },
    ];
    // Even though B was played more recently, C matches the artist and should score higher
    const result = chooseSmartContinue(current, listens, [], new Set());

    expect(result[0].id).toBe('C');
    expect(result[1].id).toBe('B');
  });

  it('scores liked songs higher', () => {
    const current = mockTrack('A');
    const listens = [
      { track: mockTrack('B'), playedAt: 101 },
    ];
    const liked = [mockTrack('C')];
    // C is liked (score 3), B is in history (score 0), C should be first
    const result = chooseSmartContinue(current, listens, liked, new Set());

    expect(result[0].id).toBe('C');
    expect(result[1].id).toBe('B');
  });

  it('deterministic output', () => {
    const current = mockTrack('A');
    const listens = [
      { track: mockTrack('B'), playedAt: 100 },
      { track: mockTrack('C'), playedAt: 100 },
    ];
    // Both score 0, both playedAt 100. Fallback is localeCompare of ID.
    // 'B' comes before 'C'
    const result1 = chooseSmartContinue(current, listens, [], new Set());
    const result2 = chooseSmartContinue(current, listens, [], new Set());

    expect(result1.map(t => t.id)).toEqual(['B', 'C']);
    expect(result2.map(t => t.id)).toEqual(['B', 'C']);
  });

  it('empty history and liked returns empty', () => {
    const current = mockTrack('A');
    const result = chooseSmartContinue(current, [], [], new Set());
    expect(result).toEqual([]);
  });

  it('respects limit parameter', () => {
    const current = mockTrack('A');
    const listens = [
      { track: mockTrack('B'), playedAt: 100 },
      { track: mockTrack('C'), playedAt: 101 },
      { track: mockTrack('D'), playedAt: 102 },
      { track: mockTrack('E'), playedAt: 103 },
    ];
    const result = chooseSmartContinue(current, listens, [], new Set(), 2);

    expect(result.length).toBe(2);
    // E and D were played most recently (highest lastPlayed)
    expect(result.map(t => t.id)).toEqual(['E', 'D']);
  });

  it('frequency scoring: tracks appearing multiple times in history score higher', () => {
    const current = mockTrack('A');
    const listens = [
      { track: mockTrack('B'), playedAt: 100 },
      { track: mockTrack('C'), playedAt: 101 },
      { track: mockTrack('B'), playedAt: 102 }, // B appears again, gets previous score bump
    ];
    const result = chooseSmartContinue(current, listens, [], new Set());

    // B has previous? 1 : 0 -> gets score 1, C has score 0
    expect(result[0].id).toBe('B');
    expect(result[1].id).toBe('C');
  });
});

describe('withLocalContinuation', () => {
  it('fills an empty discovery result from history and likes', () => {
    const current = mockTrack('A');
    const listens = [{ track: mockTrack('B'), playedAt: 100 }, { track: mockTrack('C'), playedAt: 90 }];
    const result = withLocalContinuation({
      picks: [], requested: 3, current, listens, liked: [mockTrack('D')], excludedIds: new Set(['A']),
    });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((track) => track.isAutoSuggested)).toBe(true);
    expect(result.map((track) => track.id)).not.toContain('A');
  });

  it('keeps discovery order and only tops it up', () => {
    const current = mockTrack('A');
    const discovered = mockTrack('X');
    const result = withLocalContinuation({
      picks: [discovered], requested: 2, current,
      listens: [{ track: mockTrack('B'), playedAt: 100 }], liked: [], excludedIds: new Set(['A']),
    });
    expect(result[0].id).toBe('X');
    expect(result.map((track) => track.id)).toContain('B');
  });

  it('leaves a full discovery result untouched', () => {
    const picks = [mockTrack('X'), mockTrack('Y')];
    const result = withLocalContinuation({
      picks, requested: 2, current: mockTrack('A'),
      listens: [{ track: mockTrack('B'), playedAt: 100 }], liked: [], excludedIds: new Set(['A']),
    });
    expect(result).toEqual(picks);
  });
});

describe('Smart Continue learning from plays', () => {
  const now = new Date('2026-12-22T21:00:00').getTime();
  const minutesAgo = (n: number) => now - n * 60_000;

  it('counts what he actually plays per artist inside the window', () => {
    const listens = [
      { track: mockTrack('A', { artist: { id: 'a1', name: 'Ilaiyaraaja' } }), playedAt: minutesAgo(10) },
      { track: mockTrack('B', { artist: { id: 'a1', name: 'Ilaiyaraaja' } }), playedAt: minutesAgo(20) },
      { track: mockTrack('C', { artist: { id: 'a2', name: 'Devi Sri Prasad' } }), playedAt: minutesAgo(30) },
    ];
    const taste = learnTaste(listens, now);
    expect(taste.plays).toBe(3);
    expect(taste.artistPlays.get('ilaiyaraaja')).toBe(2);
    expect(taste.artistPlays.get('devi sri prasad')).toBe(1);
  });

  it('ignores plays older than the learning window', () => {
    const stale = now - 60 * 24 * 60 * 60 * 1000;
    const taste = learnTaste([{ track: mockTrack('A'), playedAt: stale }], now);
    expect(taste.plays).toBe(0);
    expect(taste.artistPlays.size).toBe(0);
  });

  it('puts an artist he plays repeatedly ahead of one he played once', () => {
    const current = mockTrack('NOW', { artist: { id: 'other', name: 'Someone Else' } });
    const listens = [
      { track: mockTrack('X', { artist: { id: 'a1', name: 'Ilaiyaraaja' } }), playedAt: minutesAgo(60) },
      { track: mockTrack('Y', { artist: { id: 'a1', name: 'Ilaiyaraaja' } }), playedAt: minutesAgo(120) },
      { track: mockTrack('Z', { artist: { id: 'a1', name: 'Ilaiyaraaja' } }), playedAt: minutesAgo(180) },
      { track: mockTrack('W', { artist: { id: 'a2', name: 'One Off' } }), playedAt: minutesAgo(5) },
    ];
    const result = chooseSmartContinue(current, listens, [], new Set(), 4, { now });

    // W is the most recent play, but the artist he keeps returning to wins.
    expect(result[0].artist.name).toBe('Ilaiyaraaja');
    expect(result.map((t) => t.id)).toEqual(['X', 'Y', 'Z', 'W']);
  });

  it('still puts the artist playing right now first, however much he plays others', () => {
    const current = mockTrack('NOW', { artist: { id: 'a1', name: 'Ilaiyaraaja' } });
    const listens = [
      { track: mockTrack('X', { artist: { id: 'a1', name: 'Ilaiyaraaja' } }), playedAt: minutesAgo(60) },
      { track: mockTrack('P', { artist: { id: 'a3', name: 'Much Played' } }), playedAt: minutesAgo(30) },
      { track: mockTrack('Q', { artist: { id: 'a3', name: 'Much Played' } }), playedAt: minutesAgo(40) },
      { track: mockTrack('R', { artist: { id: 'a3', name: 'Much Played' } }), playedAt: minutesAgo(50) },
      { track: mockTrack('S', { artist: { id: 'a3', name: 'Much Played' } }), playedAt: minutesAgo(70) },
      { track: mockTrack('T', { artist: { id: 'a3', name: 'Much Played' } }), playedAt: minutesAgo(80) },
    ];
    const result = chooseSmartContinue(current, listens, [], new Set(), 6, { now });
    expect(result[0].id).toBe('X');
  });

  it('uses the languages he chose when the plays are otherwise equal', () => {
    const current = mockTrack('NOW', { artist: { id: 'other', name: 'Someone Else' } });
    const listens = [
      { track: mockTrack('T1', { artist: { id: 't', name: 'Telugu Act' }, language: 'Telugu' }), playedAt: minutesAgo(10) },
      { track: mockTrack('E1', { artist: { id: 'e', name: 'English Act' }, language: 'English' }), playedAt: minutesAgo(10) },
    ];
    const preferences = { languages: ['Telugu'], favoriteArtists: [], onboardingCompleted: true, updatedAt: 0 };
    const result = chooseSmartContinue(current, listens, [], new Set(), 2, { now, preferences });
    expect(result[0].id).toBe('T1');
  });
});

describe('withLocalContinuation never overfills', () => {
  const now = new Date('2026-12-22T21:00:00').getTime();

  it('returns exactly what was asked for, not the local buffer as well', () => {
    const current = mockTrack('NOW');
    const listens = Array.from({ length: 12 }, (_, i) => ({
      track: mockTrack(`H${i}`, { artist: { id: `a${i}`, name: `Artist ${i}` } }),
      playedAt: now - (i + 1) * 60_000,
    }));
    const result = withLocalContinuation({
      picks: [], requested: 5, current, listens, liked: [], excludedIds: new Set(['NOW']), now,
    });
    expect(result.length).toBe(5);
  });

  it('tops discovery up to the target without passing it', () => {
    const current = mockTrack('NOW');
    const listens = Array.from({ length: 12 }, (_, i) => ({
      track: mockTrack(`H${i}`, { artist: { id: `a${i}`, name: `Artist ${i}` } }),
      playedAt: now - (i + 1) * 60_000,
    }));
    const result = withLocalContinuation({
      picks: [mockTrack('P1'), mockTrack('P2')], requested: 4, current, listens, liked: [], excludedIds: new Set(['NOW']), now,
    });
    expect(result.length).toBe(4);
    expect(result[0].id).toBe('P1');
  });
});
