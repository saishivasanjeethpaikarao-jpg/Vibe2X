import { describe, expect, it } from 'vitest';
import { bestStreakFromDays, currentStreakFromDays, dayKey, listeningStats, onRepeatTracks } from '../listeningStats';
import { Track } from '../../../core/types';

const track = (id: string, artist: string, album?: string, language?: string): Track => ({
  id, provider: 'youtube', sourceId: id, title: `Song ${id}`,
  artist: { id: artist, name: artist }, albumImageUrl: '', duration: 200, album, language,
});

const at = (iso: string) => new Date(iso).getTime();
const NOW = at('2026-12-18T20:00:00');

const listen = (t: Track, iso: string) => ({ track: t, playedAt: at(iso) });

describe('listening stats', () => {
  it('counts a streak that ends today', () => {
    const days = new Set(['2026-12-16', '2026-12-17', '2026-12-18']);
    expect(currentStreakFromDays(days, NOW)).toBe(3);
  });

  it('keeps the streak alive when today has no play yet', () => {
    const days = new Set(['2026-12-16', '2026-12-17']);
    expect(currentStreakFromDays(days, NOW)).toBe(2);
  });

  it('drops to zero once a whole day is missed', () => {
    const days = new Set(['2026-12-15', '2026-12-16']);
    expect(currentStreakFromDays(days, NOW)).toBe(0);
  });

  it('finds the best run, not just the current one', () => {
    expect(bestStreakFromDays(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-10'])).toBe(3);
    expect(bestStreakFromDays([])).toBe(0);
  });

  it('buckets plays by local calendar day', () => {
    expect(dayKey(at('2026-12-18T00:05:00'))).toBe('2026-12-18');
    expect(dayKey(at('2026-12-18T23:55:00'))).toBe('2026-12-18');
  });

  it('ranks artists, albums, languages and tracks inside the window', () => {
    const a = track('1', 'Arijit Singh', 'Aashiqui 2', 'Hindi');
    const b = track('2', 'Arijit Singh', 'Aashiqui 2', 'Hindi');
    const c = track('3', 'Sid Sriram', 'Pushpa', 'Telugu');
    const history = [
      listen(a, '2026-12-18T10:00:00'), listen(a, '2026-12-17T10:00:00'),
      listen(b, '2026-12-17T11:00:00'), listen(c, '2026-12-16T09:00:00'),
      listen(a, '2026-12-18T18:00:00'),
    ];
    const stats = listeningStats(history, NOW);
    expect(stats.topArtists[0]).toEqual({ name: 'Arijit Singh', plays: 4 });
    expect(stats.topAlbums[0]).toEqual({ name: 'Aashiqui 2', plays: 4 });
    expect(stats.topLanguages[0]).toEqual({ name: 'Hindi', plays: 4 });
    expect(stats.topTracks[0]).toMatchObject({ track: { id: '1' }, plays: 3 });
    expect(stats.windowPlays).toBe(5);
    expect(stats.daysListened).toBe(3);
    expect(stats.hasEnoughData).toBe(true);
  });

  it('ignores plays outside the window but still counts them in the total', () => {
    const a = track('1', 'Someone');
    const history = [listen(a, '2026-12-18T10:00:00'), listen(a, '2026-09-01T10:00:00')];
    const stats = listeningStats(history, NOW);
    expect(stats.windowPlays).toBe(1);
    expect(stats.totalPlays).toBe(2);
    expect(stats.hasEnoughData).toBe(false);
  });

  it('reports nothing, honestly, for a fresh install', () => {
    const stats = listeningStats([], NOW);
    expect(stats).toMatchObject({
      windowPlays: 0, totalPlays: 0, daysListened: 0, currentStreak: 0, bestStreak: 0,
      topArtists: [], topAlbums: [], topLanguages: [], topTracks: [], hasEnoughData: false,
    });
  });
});

describe('on repeat', () => {
  it('ranks what he actually plays twice, and never pads the row', () => {
    const a = track('a', 'Arijit');
    const b = track('b', 'Sid');
    const c = track('c', 'Armaan');
    const history = [
      listen(a, '2026-12-18T10:00:00'), listen(a, '2026-12-17T10:00:00'), listen(a, '2026-12-16T10:00:00'),
      listen(b, '2026-12-18T11:00:00'), listen(b, '2026-12-17T11:00:00'),
      listen(c, '2026-12-18T12:00:00'),
    ];
    const result = onRepeatTracks(history, NOW);
    expect(result.entries.map((entry) => [entry.track.id, entry.plays])).toEqual([['a', 3], ['b', 2]]);
    expect(result.windowPlays).toBe(6);
  });

  it('stays empty rather than showing one-play tracks', () => {
    const history = [listen(track('a', 'Arijit'), '2026-12-18T10:00:00'), listen(track('b', 'Sid'), '2026-12-18T11:00:00')];
    const result = onRepeatTracks(history, NOW);
    expect(result.entries).toHaveLength(0);
    // The count still tells the screen which honest line to show.
    expect(result.windowPlays).toBe(2);
  });

  it('ignores plays older than the window and caps the row', () => {
    const old = track('old', 'Arijit');
    const history = [listen(old, '2026-09-01T10:00:00'), listen(old, '2026-09-02T10:00:00')];
    expect(onRepeatTracks(history, NOW).entries).toHaveLength(0);
    expect(onRepeatTracks(history, NOW).windowPlays).toBe(0);

    const many = Array.from({ length: 10 }, (_, index) => track(`t${index}`, 'Arijit'));
    const plays = many.flatMap((item) => [listen(item, '2026-12-18T10:00:00'), listen(item, '2026-12-17T10:00:00')]);
    expect(onRepeatTracks(plays, NOW).entries).toHaveLength(6);
  });
});
