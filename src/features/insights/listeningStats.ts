import { Track } from '../../core/types';
import { logicalSongKey } from '../../core/logicalSong';

/**
 * What the app can honestly say about how someone listens.
 *
 * Everything here is derived from the persisted listen log, never from the
 * current queue or from what happens to be loaded in the player. A small
 * library therefore produces small, true numbers rather than confident ones,
 * and `hasEnoughData` lets the UI say so instead of drawing empty charts.
 */

export type ListenEntry = { track: Track; playedAt: number };

/**
 * A counted name plus the artwork that stands for it: an artist is shown with
 * the cover of their most played track, a language with its most played song,
 * so no section ever falls back to a stock glyph.
 */
export type Counted = { name: string; plays: number; artworkUri?: string; track?: Track };

export type ListeningStats = {
  /** Plays inside the window, and the window itself, so the UI can label it. */
  windowDays: number;
  windowPlays: number;
  totalPlays: number;
  daysListened: number;
  currentStreak: number;
  bestStreak: number;
  topArtists: Counted[];
  topAlbums: Counted[];
  topLanguages: Counted[];
  /** One entry per song, merged across uploads of the same recording. */
  topTracks: { track: Track; plays: number }[];
  /** False until there is enough to be worth showing. */
  hasEnoughData: boolean;
};

export const STATS_WINDOW_DAYS = 30;
const MIN_PLAYS = 5;
const MIN_DAYS = 2;

/** Local calendar day key. Listening at 11pm and 1am is two days, as it should be. */
export function dayKey(ms: number): string {
  const date = new Date(ms);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function shiftDays(ms: number, days: number): number {
  const date = new Date(ms);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/**
 * Consecutive days ending today. A day with no listening yet does not break the
 * streak until it is over, which is how every listening app behaves and stops
 * the count from flickering to zero each morning.
 */
export function currentStreakFromDays(days: ReadonlySet<string>, now: number): number {
  let cursor = now;
  if (!days.has(dayKey(cursor))) {
    cursor = shiftDays(cursor, -1);
    if (!days.has(dayKey(cursor))) return 0;
  }
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor = shiftDays(cursor, -1);
  }
  return streak;
}

export function bestStreakFromDays(days: readonly string[]): number {
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const day of sorted) {
    if (previous === null) run = 1;
    else {
      const previousMs = new Date(`${previous}T00:00:00`).getTime();
      run = dayKey(shiftDays(previousMs, 1)) === day ? run + 1 : 1;
    }
    best = Math.max(best, run);
    previous = day;
  }
  return best;
}

function bumpCounted(map: Map<string, Counted>, key: string, track: Track): void {
  if (!key) return;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { name: key, plays: 1, artworkUri: track.albumImageUrl || undefined, track });
    return;
  }
  existing.plays += 1;
  // Keep the first cover we saw, but prefer a real one over a missing one.
  if (!existing.artworkUri && track.albumImageUrl) {
    existing.artworkUri = track.albumImageUrl;
    existing.track = track;
  }
}

function topCounted(map: Map<string, Counted>, limit: number): Counted[] {
  return [...map.values()]
    .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export function listeningStats(
  history: readonly ListenEntry[],
  now: number = Date.now(),
  windowDays: number = STATS_WINDOW_DAYS,
  limit: number = 5,
): ListeningStats {
  const windowStart = now - windowDays * 24 * 60 * 60 * 1000;
  const inWindow = history.filter((entry) => entry.playedAt >= windowStart && entry.playedAt <= now);
  const days = new Set(inWindow.map((entry) => dayKey(entry.playedAt)));

  const artists = new Map<string, Counted>();
  const albums = new Map<string, Counted>();
  const languages = new Map<string, Counted>();
  // Keyed by the logical song, not the provider id: the same recording can be
  // stored under two ids (a different upload, a local copy), and one song must
  // never appear twice or count twice.
  const tracks = new Map<string, { track: Track; plays: number }>();

  for (const entry of inWindow) {
    bumpCounted(artists, entry.track.artist?.name?.trim() ?? '', entry.track);
    bumpCounted(albums, entry.track.album?.trim() ?? '', entry.track);
    bumpCounted(languages, entry.track.language?.trim() ?? '', entry.track);
    const key = logicalSongKey(entry.track);
    const existing = tracks.get(key);
    if (existing) {
      existing.plays += 1;
      if (!existing.track.albumImageUrl && entry.track.albumImageUrl) existing.track = entry.track;
    } else tracks.set(key, { track: entry.track, plays: 1 });
  }

  const topTracks = [...tracks.values()]
    .sort((a, b) => b.plays - a.plays || a.track.title.localeCompare(b.track.title))
    .slice(0, limit);

  const daysListened = days.size;

  return {
    windowDays,
    windowPlays: inWindow.length,
    totalPlays: history.length,
    daysListened,
    currentStreak: currentStreakFromDays(days, now),
    bestStreak: bestStreakFromDays([...days]),
    topArtists: topCounted(artists, limit),
    topAlbums: topCounted(albums, limit),
    topLanguages: topCounted(languages, limit),
    topTracks,
    hasEnoughData: inWindow.length >= MIN_PLAYS && daysListened >= MIN_DAYS,
  };
}

/**
 * "On repeat": what he actually plays again and again, from the same listen log
 * History reads. A song needs two plays inside the window to qualify, so the row
 * never pads itself with tracks he barely touched just to fill the space.
 */
export const ON_REPEAT_MIN_PLAYS = 2;

export type RepeatEntry = { track: Track; plays: number };

export function onRepeatTracks(
  history: readonly ListenEntry[],
  now: number = Date.now(),
  limit = 6,
): { entries: RepeatEntry[]; windowPlays: number } {
  const windowStart = now - STATS_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const counts = new Map<string, RepeatEntry>();
  let windowPlays = 0;
  for (const entry of history) {
    if (entry.playedAt < windowStart || entry.playedAt > now) continue;
    windowPlays += 1;
    const key = logicalSongKey(entry.track);
    const existing = counts.get(key);
    if (existing) {
      existing.plays += 1;
      if (!existing.track.albumImageUrl && entry.track.albumImageUrl) existing.track = entry.track;
    } else counts.set(key, { track: entry.track, plays: 1 });
  }
  const entries = [...counts.values()]
    .filter((entry) => entry.plays >= ON_REPEAT_MIN_PLAYS)
    .sort((a, b) => b.plays - a.plays || a.track.title.localeCompare(b.track.title))
    .slice(0, limit);
  return { entries, windowPlays };
}
