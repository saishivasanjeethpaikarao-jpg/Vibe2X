import { Track } from '../core/types';
import { Lyrics, LyricsProvider, LyricLine } from './LyricsService';

/**
 * LRCLIB: a free, openly accessible lyrics service. No API key, CORS enabled,
 * and it asks only that clients identify themselves in a header.
 * https://lrclib.net/docs
 *
 * Lyrics are fetched per song on request, never prefetched in bulk. Timing is
 * only used when the service supplies it; plain lyrics are shown as plain.
 */

const BASE = 'https://lrclib.net';
const CLIENT = 'Vibe2X 0.1.0 (https://github.com/saishivasanajeethpaikarao-jpg/Vibe2X)';

type LrclibRecord = {
  id?: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
};

/** `[mm:ss.xx] line` (and the occasional `[hh:mm:ss.xx]`). */
const LRC_LINE = /^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s?(.*)$/;

export function parseLrc(value: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of value.split(/\r?\n/)) {
    const match = LRC_LINE.exec(raw.trim());
    if (!match) continue;
    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const fraction = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
    const text = match[4].trim();
    if (!text) continue;
    lines.push({ time: minutes * 60 + seconds + fraction, text });
  }
  return lines;
}

export function parsePlain(value: string): LyricLine[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => ({ text }));
}

function toLyrics(track: Track, record: LrclibRecord): Lyrics | null {
  if (record.instrumental) return null;
  const synced = record.syncedLyrics ? parseLrc(record.syncedLyrics) : [];
  if (synced.length) {
    return { trackId: track.id, lines: synced, synced: true, source: 'LRCLIB' };
  }
  const plain = record.plainLyrics ? parsePlain(record.plainLyrics) : [];
  if (plain.length) {
    return { trackId: track.id, lines: plain, synced: false, source: 'LRCLIB' };
  }
  return null;
}

/** Strip the decoration providers put around titles: "(From "X")", "[Official Video]". */
function cleanTitle(title: string): string {
  return title
    .replace(/\((?:from|feat|ft)\.?[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

async function request(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`${BASE}${path}`, {
    headers: { 'Lrclib-Client': CLIENT, 'X-User-Agent': CLIENT },
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`lrclib_${response.status}`);
  return response.json();
}

function pickBest(records: LrclibRecord[], track: Track): LrclibRecord | null {
  if (!Array.isArray(records) || !records.length) return null;
  const wanted = Number.isFinite(track.duration) && track.duration > 0 ? track.duration : null;
  const withLyrics = records.filter((record) => record?.syncedLyrics || record?.plainLyrics);
  const pool = withLyrics.length ? withLyrics : records;
  if (!wanted) return pool[0] ?? null;
  return pool
    .slice()
    .sort((a, b) => Math.abs((a.duration ?? 0) - wanted) - Math.abs((b.duration ?? 0) - wanted))[0] ?? null;
}

export const lrclibProvider: LyricsProvider = {
  id: 'lrclib',
  async fetch(track: Track, signal?: AbortSignal): Promise<Lyrics | null> {
    const title = cleanTitle(track.title);
    const artist = track.artist.name;
    const duration = Number.isFinite(track.duration) && track.duration > 0 ? Math.round(track.duration) : null;

    // Exact lookup first, which is what the service recommends when the artist,
    // title and duration are all known.
    if (duration) {
      const params = new URLSearchParams({
        artist_name: artist,
        track_name: title,
        duration: String(duration),
      });
      const exact = await request(`/api/get?${params.toString()}`, signal).catch(() => null);
      const lyrics = exact ? toLyrics(track, exact as LrclibRecord) : null;
      if (lyrics) return lyrics;
    }

    // Then a search, picking the closest duration rather than the first hit.
    const search = await request(`/api/search?q=${encodeURIComponent(`${title} ${artist}`)}`, signal).catch(() => null);
    const best = pickBest(Array.isArray(search) ? search as LrclibRecord[] : [], track);
    return best ? toLyrics(track, best) : null;
  },
};
