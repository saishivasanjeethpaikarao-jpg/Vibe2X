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
