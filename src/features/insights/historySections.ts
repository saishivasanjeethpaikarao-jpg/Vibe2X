import { Track } from '../../core/types';
import { logicalSongKey } from '../../core/logicalSong';
import { Counted, ListenEntry, ListeningStats } from './listeningStats';

/**
 * The named sections History is split into.
 *
 * Each one is its own page: stacked inline they fill the whole tab, so the tab
 * shows a preview of each and the page holds the full list.
 */
export type HistorySectionId = 'artists' | 'tracks' | 'albums' | 'languages' | 'for-you';

export const HISTORY_SECTIONS: { id: HistorySectionId; title: string; blurb: string }[] = [
  { id: 'artists', title: 'Top artists', blurb: 'Who you play the most, with the cover of their most played song.' },
  { id: 'tracks', title: 'Most played', blurb: 'Every song you played in the window, most played first.' },
  { id: 'albums', title: 'Albums', blurb: 'The records you keep coming back to.' },
  { id: 'languages', title: 'Languages', blurb: 'What you listen to, by the language it is in.' },
  { id: 'for-you', title: 'For you', blurb: 'Picks that follow from what you already play.' },
];

export function historySectionTitle(id: HistorySectionId): string {
  return HISTORY_SECTIONS.find((section) => section.id === id)?.title ?? 'History';
}

export function historySectionBlurb(id: HistorySectionId): string {
  return HISTORY_SECTIONS.find((section) => section.id === id)?.blurb ?? '';
}

/** One row on a section page, whatever the section is counting. */
export type SectionRow = {
  key: string;
  title: string;
  subtitle?: string;
  artworkUri?: string;
  plays: number;
  /** Everything this row stands for, so a tap can play it. */
  tracks: Track[];
};

function groupTracks(history: readonly ListenEntry[], keyOf: (track: Track) => string) {
  const groups = new Map<string, Track[]>();
  for (const entry of history) {
    const key = keyOf(entry.track);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(entry.track);
    else groups.set(key, [entry.track]);
  }
  return groups;
}

/** Every track of this artist, album or language that appears in the log. */
function playsFor(history: readonly ListenEntry[], keyOf: (track: Track) => string, key: string): Track[] {
  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const entry of history) {
    if (keyOf(entry.track) !== key) continue;
    const id = logicalSongKey(entry.track);
    if (seen.has(id)) continue;
    seen.add(id);
    tracks.push(entry.track);
  }
  return tracks;
}

function fromCounted(history: readonly ListenEntry[], counted: Counted[], keyOf: (track: Track) => string): SectionRow[] {
  return counted.map((entry) => ({
    key: entry.name,
    title: entry.name,
    artworkUri: entry.artworkUri,
    plays: entry.plays,
    tracks: playsFor(history, keyOf, entry.name),
  }));
}

/**
 * The rows for one section, most played first.
 *
 * Artists, albums and languages are represented by the cover of their most
 * played song rather than by a glyph, and songs are merged by logical identity
 * so one recording is one row.
 */
export function historySectionRows(
  history: readonly ListenEntry[],
  stats: ListeningStats,
  id: HistorySectionId,
  limit = 100,
): SectionRow[] {
  if (id === 'artists') {
    return fromCounted(history, stats.topArtists, (track) => track.artist?.name?.trim() ?? '').slice(0, limit);
  }
  if (id === 'albums') {
    return fromCounted(history, stats.topAlbums, (track) => track.album?.trim() ?? '').slice(0, limit);
  }
  if (id === 'languages') {
    return fromCounted(history, stats.topLanguages, (track) => track.language?.trim() ?? '').slice(0, limit);
  }
  if (id === 'tracks') {
    return stats.topTracks.slice(0, limit).map((entry) => ({
      key: logicalSongKey(entry.track),
      title: entry.track.title,
      subtitle: entry.track.artist.name,
      artworkUri: entry.track.albumImageUrl || undefined,
      plays: entry.plays,
      tracks: [entry.track],
    }));
  }
  return [];
}

export { groupTracks };
