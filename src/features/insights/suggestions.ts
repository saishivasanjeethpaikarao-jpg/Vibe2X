import { MusicPreferences } from '../../core/musicPreferences';
import { Track } from '../../core/types';
import { ListenEntry, listeningStats } from './listeningStats';

/**
 * Suggestions built from what this person actually plays.
 *
 * The rules are deliberately simple and explainable: an artist they play a lot,
 * a language they chose, a track from an album they keep returning to, something
 * they added recently, or something that sits beside what is playing now. Every
 * suggestion carries the reason it was chosen, so the row never asks anyone to
 * trust a black box, and the caller gets a plain basis line describing how much
 * the app actually knows.
 */

export type SuggestionKind = 'artist' | 'language' | 'album' | 'recent' | 'adjacent' | 'library';

export type Suggestion = {
  track: Track;
  kind: SuggestionKind;
  reason: string;
  score: number;
};

export type SuggestionResult = {
  suggestions: Suggestion[];
  /** Plain-language description of what these are based on. */
  basis: string;
  /** True when there was not enough listening history to personalise. */
  cold: boolean;
};

export type SuggestionInput = {
  /** Everything the person can play: playlists, likes, imports. */
  library: readonly Track[];
  history: readonly ListenEntry[];
  liked: readonly Track[];
  preferences?: MusicPreferences;
  /** What is playing now, if anything. */
  current?: Track | null;
  excludeIds?: ReadonlySet<string>;
  limit?: number;
  now?: number;
};

const DAY = 24 * 60 * 60 * 1000;

export function buildSuggestions(input: SuggestionInput): SuggestionResult {
  const now = input.now ?? Date.now();
  const limit = input.limit ?? 8;
  const exclude = new Set(input.excludeIds ?? []);
  if (input.current) exclude.add(input.current.id);

  const stats = listeningStats(input.history, now);
  const likedIds = new Set(input.liked.map((track) => track.id));
  const languages = new Set((input.preferences?.languages ?? []).map((language) => language.toLocaleLowerCase()));

  // Plays per artist inside the window, so "you play X" is measured, not assumed.
  const artistPlays = new Map(stats.topArtists.map((artist) => [artist.name.toLocaleLowerCase(), artist.plays]));
  const albumPlays = new Map(stats.topAlbums.map((album) => [album.name.toLocaleLowerCase(), album.plays]));
  const lastPlayed = new Map<string, number>();
  for (const entry of input.history) {
    const previous = lastPlayed.get(entry.track.id) ?? 0;
    if (entry.playedAt > previous) lastPlayed.set(entry.track.id, entry.playedAt);
  }

  const seen = new Set<string>();
  const candidates: Suggestion[] = [];

  for (const track of input.library) {
    if (!track || !track.id || seen.has(track.id) || exclude.has(track.id)) continue;
    seen.add(track.id);

    const artist = (track.artist?.name ?? '').trim().toLocaleLowerCase();
    const album = (track.album ?? '').trim().toLocaleLowerCase();
    const language = (track.language ?? '').trim().toLocaleLowerCase();
    const plays = artistPlays.get(artist) ?? 0;
    const albumCount = albumPlays.get(album) ?? 0;
    const playedAt = lastPlayed.get(track.id) ?? 0;
    const age = playedAt ? now - playedAt : Infinity;

    let score = 0;
    let kind: SuggestionKind = 'library';
    let reason = 'From your library';

    if (input.current) {
      const currentArtist = (input.current.artist?.name ?? '').trim().toLocaleLowerCase();
      const currentAlbum = (input.current.album ?? '').trim().toLocaleLowerCase();
      if (artist && artist === currentArtist) {
        score += 4;
        kind = 'adjacent';
        reason = `More ${track.artist.name}`;
      } else if (album && album === currentAlbum) {
        score += 2.5;
        kind = 'adjacent';
        reason = `From ${track.album}`;
      }
    }

    if (plays > 0) {
      score += Math.min(plays, 8) * 1.2;
      if (kind === 'library') {
        kind = 'artist';
        reason = `You play ${track.artist.name}`;
      }
    }
    if (albumCount > 0 && kind === 'library') {
      score += Math.min(albumCount, 5) * 0.8;
      kind = 'album';
      reason = `From ${track.album}`;
    }
    if (language && languages.has(language) && kind === 'library') {
      score += 1.5;
      kind = 'language';
      reason = `${track.language}, one of your languages`;
    }
    if (likedIds.has(track.id)) {
      score += 2;
      if (kind === 'library') {
        kind = 'recent';
        reason = 'You liked this';
      }
    }

    // Freshness: something unheard is worth surfacing, something played an hour
    // ago is not.
    if (!playedAt) score += 0.6;
    else if (age < DAY) score -= 4;
    else if (age < 7 * DAY) score -= 1.5;
    else score += 0.3;

    // Local files have no play history to learn from yet; nudge them so a small
    // streaming library does not bury the music they imported themselves.
    if (track.provider === 'local' && plays === 0 && !playedAt) score += 0.4;

    if (score <= 0) continue;
    candidates.push({ track, kind, reason, score });
  }

  candidates.sort((a, b) => b.score - a.score || a.track.title.localeCompare(b.track.title));

  const suggestions = candidates.slice(0, limit);
  const cold = !stats.hasEnoughData;

  let basis: string;
  if (stats.totalPlays === 0) {
    // Never claim nothing has played while a session is running: the footer
    // sits under a queue that may already be three tracks in.
    basis = input.current
      ? 'These come from your library. Play a few through and suggestions start following what you listen to.'
      : 'Nothing played yet. These come from your library, and this page fills in as you listen.';
  } else if (cold) {
    basis = `${stats.windowPlays} ${stats.windowPlays === 1 ? 'play' : 'plays'} so far. Suggestions get sharper as you listen.`;
  } else {
    basis = `Based on ${stats.windowPlays} plays across ${stats.daysListened} ${stats.daysListened === 1 ? 'day' : 'days'} in the last ${stats.windowDays} days.`;
  }

  return { suggestions, basis, cold };
}
