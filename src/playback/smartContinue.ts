import { MusicPreferences } from '../core/musicPreferences';
import { Track } from '../core/types';

export type Listen = { track: Track; playedAt: number };

export function mayStartSmartContinue(input: {
  trackCompleted: boolean;
  hasUpcoming: boolean;
  enabled: boolean;
  sleepTimerExpired: boolean;
}): boolean {
  return input.trackCompleted && !input.hasUpcoming && input.enabled && !input.sleepTimerExpired;
}

/**
 * Hour-distance between two times of day, wrapping around midnight.
 * Returns 0–12 (e.g. 2am vs 10pm = 4 hours, not 20).
 */
function hourDistance(a: number, b: number): number {
  const diff = Math.abs(a - b);
  return diff > 12 ? 24 - diff : diff;
}

/** How far back the learned taste is read. Older plays stop counting. */
export const TASTE_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What the persisted listen log says he actually plays.
 *
 * This is the learning half of Smart Continue. It reads the same history the
 * History screen reads and counts it per artist and per language inside a
 * rolling window, so an artist he played ten times this month outranks one he
 * played once. Nothing is invented: with no history every count is zero and
 * the order falls back to likes, favourites and recency exactly as before.
 */
export type LearnedTaste = {
  /** Plays per artist name inside the window. */
  artistPlays: Map<string, number>;
  /** Plays per language inside the window. */
  languagePlays: Map<string, number>;
  /** Listens inside the window, so the caller can say how much it knows. */
  plays: number;
};

const artistKey = (track: Track): string => (track.artist?.name ?? '').trim().toLocaleLowerCase();
const languageKey = (track: Track): string => (track.language ?? '').trim().toLocaleLowerCase();

export function learnTaste(listens: readonly Listen[], now: number = Date.now()): LearnedTaste {
  const windowStart = now - TASTE_WINDOW_DAYS * DAY_MS;
  const artistPlays = new Map<string, number>();
  const languagePlays = new Map<string, number>();
  let plays = 0;

  for (const entry of listens) {
    const playedAt = entry.playedAt ?? 0;
    if (!playedAt || playedAt < windowStart || playedAt > now) continue;
    plays += 1;
    const artist = artistKey(entry.track);
    if (artist) artistPlays.set(artist, (artistPlays.get(artist) ?? 0) + 1);
    const language = languageKey(entry.track);
    if (language) languagePlays.set(language, (languagePlays.get(language) ?? 0) + 1);
  }

  return { artistPlays, languagePlays, plays };
}

/**
 * Weights, kept in one place so the order can be read without reconstructing
 * it from the code. An artist match with what is playing now still leads,
 * because that is the one signal that is always right; what he actually plays
 * breaks the ties behind it.
 */
const WEIGHT_SAME_ARTIST = 6;
const WEIGHT_LIKED = 3;
const WEIGHT_FAVOURITE_ARTIST = 2;
const MAX_WEIGHT_ARTIST_PLAYS = 4;
const MAX_WEIGHT_LANGUAGE_PLAYS = 2;
const WEIGHT_PREFERRED_LANGUAGE = 1;
const WEIGHT_SAME_TIME_OF_DAY = 2;
const WEIGHT_SAME_TIME_OF_DAY_NEAR = 1;
const WEIGHT_PLAYED_BEFORE = 1;

export type SmartContinueOptions = {
  /** Languages and favourite artists he picked himself. */
  preferences?: MusicPreferences;
  /** Injected in tests; defaults to now. */
  now?: number;
};

/** A local, stable continuation. No search-result ordering or network call is involved. */
export function chooseSmartContinue(
  current: Track,
  listens: Listen[],
  liked: Track[],
  excludedIds: ReadonlySet<string>,
  limit = 10,
  options: SmartContinueOptions = {}
): Track[] {
  const candidates = new Map<string, { track: Track; score: number; lastPlayed: number }>();
  const currentArtist = artistKey(current);
  const now = options.now ?? Date.now();
  const currentHour = new Date(now).getHours();
  const taste = learnTaste(listens, now);
  const favouriteArtists = new Set(
    (options.preferences?.favoriteArtists ?? []).map((artist) => artist.name.trim().toLocaleLowerCase()).filter(Boolean)
  );
  const preferredLanguages = new Set(
    (options.preferences?.languages ?? []).map((language) => language.trim().toLocaleLowerCase()).filter(Boolean)
  );

  const consider = (track: Track, playedAt: number, likedTrack: boolean) => {
    if (track.id === current.id || excludedIds.has(track.id)) return;
    const previous = candidates.get(track.id);
    const artist = artistKey(track);
    const language = languageKey(track);
    const artistMatch = Boolean(artist) && artist === currentArtist;

    // Time-of-day signal: tracks played within ±2 hours of now score higher.
    let timeScore = 0;
    if (playedAt > 0) {
      const playedHour = new Date(playedAt).getHours();
      const dist = hourDistance(playedHour, currentHour);
      if (dist <= 2) timeScore = WEIGHT_SAME_TIME_OF_DAY;
      else if (dist <= 4) timeScore = WEIGHT_SAME_TIME_OF_DAY_NEAR;
    }

    // What he actually plays, counted over the window. Capped so a single
    // much-played artist cannot drown out the song playing right now.
    const artistPlays = Math.min(MAX_WEIGHT_ARTIST_PLAYS, taste.artistPlays.get(artist) ?? 0);
    const languagePlays = Math.min(MAX_WEIGHT_LANGUAGE_PLAYS, taste.languagePlays.get(language) ?? 0);

    const score =
      (artistMatch ? WEIGHT_SAME_ARTIST : 0) +
      artistPlays +
      (likedTrack ? WEIGHT_LIKED : 0) +
      (favouriteArtists.has(artist) ? WEIGHT_FAVOURITE_ARTIST : 0) +
      languagePlays +
      (preferredLanguages.has(language) ? WEIGHT_PREFERRED_LANGUAGE : 0) +
      timeScore +
      (previous ? WEIGHT_PLAYED_BEFORE : 0);

    candidates.set(track.id, {
      track,
      score: Math.max(score, previous?.score ?? 0),
      lastPlayed: Math.max(playedAt, previous?.lastPlayed ?? 0),
    });
  };

  for (const entry of listens) consider(entry.track, entry.playedAt, false);
  for (const track of liked) consider(track, 0, true);

  return [...candidates.values()]
    .sort((a, b) => b.score - a.score || b.lastPlayed - a.lastPlayed || a.track.id.localeCompare(b.track.id))
    .slice(0, Math.max(0, limit))
    .map(({ track }) => ({ ...track, isAutoSuggested: true }));
}

/**
 * Top provider discovery up with the local continuation.
 *
 * Discovery can come back with nothing: no network, no related endpoint, or
 * every candidate filtered out. The queue still has to keep going from what he
 * has listened to and liked, so a thin result is topped up from history before
 * Smart Continue gives up and says the queue is empty.
 *
 * The result is never longer than `requested`. The local side is asked for a
 * couple more than it needs so a duplicate cannot leave the queue short, but
 * the extra is a buffer, not picks: without the final cut a fifteen-deep fill
 * could report seventeen.
 */
export function withLocalContinuation(input: {
  picks: Track[];
  requested: number;
  current: Track;
  listens: Listen[];
  liked: Track[];
  excludedIds: ReadonlySet<string>;
  preferences?: MusicPreferences;
  now?: number;
}): Track[] {
  const { picks, requested, current, listens, liked, excludedIds } = input;
  const target = Math.max(0, requested);
  if (picks.length >= target) return picks.slice(0, target);
  const seen = new Set(picks.map((track) => track.id));
  const exclude = new Set([...excludedIds, ...seen]);
  const local = chooseSmartContinue(current, listens, liked, exclude, target - picks.length + 2, {
    preferences: input.preferences,
    now: input.now,
  });
  return [...picks, ...local.filter((track) => !seen.has(track.id))].slice(0, target);
}
