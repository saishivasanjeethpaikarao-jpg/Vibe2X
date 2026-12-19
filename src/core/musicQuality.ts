import { Track } from './types';

/**
 * Whether a provider result is a real track rather than an upload that merely
 * mentions one.
 *
 * Search on the public endpoints returns channel uploads alongside music: 8D
 * and bass-boosted edits, karaoke and cover compilations, "jukebox" and
 * full-album mixes, episodes and podcasts. They are not what a music app should
 * put on the home screen, and they are the ones that arrive without artwork
 * because nobody licensed a cover for them.
 */
const EDIT_TITLE = /\b(8\s?d|bass\s?boost(ed)?|slowed(\s*(and|&|\+)\s*reverb)?|reverb(ed)?|nightcore|sped\s?up)\b/i;
const NON_SONG_TITLE = /\b(karaoke|instrumental|jukebox|mashup|medley|megamix|mega\s?mix|non[\s-]?stop|compilation|full\s?album|all\s?songs|episode|podcast|interview|reaction|tutorial|lesson|ringtone)\b/i;
/** Channels that re-upload rather than release. */
const REPOSTER_CHANNEL = /\b(copies|reposts?|uploads?|jukebox|karaoke|mashups?|compilations?)\b|venue\b|\bedits?\b/i;

/** Long enough to be a mix or an episode rather than a song. */
const MAX_SONG_SECONDS = 12 * 60;
const MIN_SONG_SECONDS = 20;

export function looksLikeRealTrack(track: Track): boolean {
  // Local files are the user's own; never second-guess them.
  if (track.provider === 'local') return true;

  const title = track.title ?? '';
  const channel = track.artist?.name ?? '';

  if (EDIT_TITLE.test(title) || NON_SONG_TITLE.test(title)) return false;
  if (REPOSTER_CHANNEL.test(channel) && !/topic$/i.test(channel)) return false;
  // No artwork is the fingerprint of a re-upload; a released track always has one.
  if (!track.albumImageUrl) return false;

  const seconds = track.duration ?? 0;
  if (seconds > MAX_SONG_SECONDS) return false;
  if (seconds > 0 && seconds < MIN_SONG_SECONDS) return false;

  return true;
}

/** Drops everything that is not a real track, keeping the order. */
export function realTracksOnly(tracks: Track[]): Track[] {
  return tracks.filter(looksLikeRealTrack);
}
