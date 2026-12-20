import { Track } from '../../core/types';
import { logicalSongKey } from '../../core/logicalSong';

/**
 * What Home asks the catalogue for.
 *
 * Each shelf is named for the query behind it, so a shelf never claims to be
 * something it is not: "Popular in Telugu" is a Telugu songs query, "New
 * releases" is a new-releases query. His own listening only seeds the query,
 * so a shelf is not just the handful of songs he already has.
 */
export type ShelfPlan = { id: string; title: string; query: string };

export function shelfPlan({
  languages,
  artists,
}: {
  languages: string[];
  artists: string[];
}): ShelfPlan[] {
  const plan: ShelfPlan[] = [];
  for (const artist of artists.slice(0, 2)) {
    plan.push({ id: `artist:${artist}`, title: `More like ${artist}`, query: `${artist} songs` });
  }
  for (const language of languages.slice(0, 2)) {
    plan.push({ id: `language:${language}`, title: `Popular in ${language}`, query: `${language} hit songs` });
  }
  plan.push({ id: 'trending', title: 'Trending in India', query: 'trending India songs' });
  plan.push({ id: 'new', title: 'New releases', query: 'new music releases' });
  plan.push({ id: 'hits', title: 'Top hits', query: 'top hits' });
  plan.push({ id: 'chill', title: 'Chill', query: 'chill relaxing songs' });
  return plan;
}

/**
 * Identity of a shelf fetch.
 *
 * Two plans with the same queries describe the same shelves, however many
 * listens were recorded in between. Home keys its fetch on this string, so a
 * new listening history does not turn into seven new searches.
 */
export function shelfQueryKeyOf(plan: readonly ShelfPlan[]): string {
  // Sorted, so the same two artists in a different order are the same fetch.
  return plan.map((entry) => `${entry.id}|${entry.query}`).sort().join(';');
}

/**
 * Cards for a shelf: one per song, nothing he already has, and never a row that
 * is mostly dead space. A shelf with fewer than `minimum` cards is dropped
 * rather than shown with a wide gap.
 */
export function shelfCards(
  tracks: readonly Track[],
  { excludeKeys, minimum = 4, limit = 10 }: { excludeKeys: Set<string>; minimum?: number; limit?: number },
): Track[] {
  const seen = new Set<string>();
  const cards: Track[] = [];
  for (const track of tracks) {
    const key = logicalSongKey(track);
    if (excludeKeys.has(key) || seen.has(key)) continue;
    seen.add(key);
    cards.push(track);
    if (cards.length >= limit) break;
  }
  return cards.length >= minimum ? cards : [];
}

/**
 * Which kind of thing a shelf holds. Home varies its rhythm by family: songs
 * stay compact rows, an artist shelf keeps its round avatar, and the top
 * catalogue shelf becomes the two-up hero. The chip row filters on the same
 * value, so a chip can never promise a shape the page does not have.
 */
export type ShelfFamily = 'song' | 'artist' | 'playlist' | 'language';

export type ShelfFilter = 'all' | 'songs' | 'playlists' | 'artists';

export const SHELF_FILTERS: { id: ShelfFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'artists', label: 'Artists' },
];

export function familyOfShelfId(id: string): ShelfFamily {
  if (id.startsWith('artist:')) return 'artist';
  if (id.startsWith('playlist:') || id.startsWith('pinned:')) return 'playlist';
  if (id.startsWith('language:')) return 'language';
  return 'song';
}

/** Language tiles are songs to play, so they travel with the Songs chip. */
export function shelfVisible(family: ShelfFamily, filter: ShelfFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'songs') return family === 'song' || family === 'language';
  if (filter === 'playlists') return family === 'playlist';
  return family === 'artist';
}
