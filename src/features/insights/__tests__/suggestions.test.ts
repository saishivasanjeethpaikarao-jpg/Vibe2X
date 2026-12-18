import { describe, expect, it } from 'vitest';
import { buildSuggestions } from '../suggestions';
import { Track } from '../../../core/types';
import { DEFAULT_MUSIC_PREFERENCES } from '../../../core/musicPreferences';

const NOW = new Date('2026-12-18T20:00:00').getTime();
const day = (n: number) => NOW - n * 24 * 60 * 60 * 1000;

const track = (id: string, artist: string, opts: Partial<Track> = {}): Track => ({
  id, provider: 'youtube', sourceId: id, title: `Song ${id}`,
  artist: { id: artist, name: artist }, albumImageUrl: '', duration: 200, ...opts,
});

describe('suggestions from listening history', () => {
  const arijit1 = track('a1', 'Arijit Singh', { album: 'Aashiqui 2', language: 'Hindi' });
  const arijit2 = track('a2', 'Arijit Singh', { album: 'Aashiqui 2', language: 'Hindi' });
  const telugu1 = track('t1', 'Sid Sriram', { album: 'Pushpa', language: 'Telugu' });
  const cold1 = track('c1', 'Unknown Band', { album: 'Demo', language: 'English' });

  const history = [
    { track: arijit1, playedAt: day(2) },
    { track: arijit1, playedAt: day(3) },
    { track: arijit1, playedAt: day(4) },
    { track: telugu1, playedAt: day(5) },
    { track: arijit1, playedAt: day(6) },
  ];

  const preferences = { ...DEFAULT_MUSIC_PREFERENCES, languages: ['Telugu', 'Hindi'], onboardingCompleted: true };

  it('puts an artist they keep playing at the top and says why', () => {
    const result = buildSuggestions({
      library: [arijit1, arijit2, telugu1, cold1],
      history, liked: [], preferences, now: NOW, limit: 4,
    });
    expect(result.cold).toBe(false);
    expect(result.suggestions[0].track.id).toBe('a2');
    expect(result.suggestions[0].reason).toBe('You play Arijit Singh');
    expect(result.basis).toContain('plays');
    expect(result.basis).toContain('last 30 days');
  });

  it('never suggests the track that is already playing', () => {
    const result = buildSuggestions({
      library: [arijit1, arijit2], history, liked: [], preferences, current: arijit1, now: NOW,
    });
    expect(result.suggestions.map((s) => s.track.id)).not.toContain('a1');
  });

  it('prefers what sits beside the current track', () => {
    const result = buildSuggestions({
      library: [arijit1, arijit2, telugu1], history, liked: [], preferences, current: arijit1, now: NOW,
    });
    expect(result.suggestions[0].track.id).toBe('a2');
    expect(result.suggestions[0].kind).toBe('adjacent');
  });

  it('pushes away a track played an hour ago', () => {
    const recent = { track: arijit2, playedAt: NOW - 60 * 60 * 1000 };
    const result = buildSuggestions({
      library: [arijit1, arijit2, telugu1], history: [...history, recent], liked: [], preferences, now: NOW, limit: 3,
    });
    expect(result.suggestions[0].track.id).not.toBe('a2');
  });

  it('is honest with a fresh install: library picks, a cold basis line, no invented confidence', () => {
    const result = buildSuggestions({ library: [arijit1, telugu1], history: [], liked: [], preferences, now: NOW });
    expect(result.cold).toBe(true);
    expect(result.basis).toContain('Nothing played yet');
    expect(result.suggestions.every((s) => s.kind === 'library' || s.kind === 'language')).toBe(true);
  });

  it('degrades to a small-history basis instead of pretending to know', () => {
    const result = buildSuggestions({
      library: [arijit1, arijit2], history: [history[0]], liked: [], preferences, now: NOW,
    });
    expect(result.cold).toBe(true);
    expect(result.basis).toContain('1 play');
  });

  it('respects exclusions and returns nothing when there is nothing to offer', () => {
    const result = buildSuggestions({
      library: [arijit1], history, liked: [], preferences, now: NOW, excludeIds: new Set(['a1']),
    });
    expect(result.suggestions).toEqual([]);
  });
});
