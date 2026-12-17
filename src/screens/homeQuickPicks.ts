import type { Playlist } from '../core/types';

export const HOME_PICK_FILTERS = ['All', 'Playlists', 'Languages'] as const;
export type HomePickFilter = (typeof HOME_PICK_FILTERS)[number];
export type HomePickShortcut = 'preferences' | 'library' | 'local' | 'import' | 'history' | 'search';
export type HomePick =
  | { id: 'liked'; title: string; kind: 'liked' }
  | { id: string; title: string; kind: 'playlist'; playlist: Playlist }
  | { id: string; title: string; kind: 'language' }
  | { id: string; title: string; kind: 'shortcut'; target: HomePickShortcut };

const shortcuts: HomePick[] = [
  { id: 'pick-choose-languages', kind: 'shortcut', target: 'preferences', title: 'Choose languages' },
  { id: 'pick-library', kind: 'shortcut', target: 'library', title: 'Your library' },
  { id: 'pick-local', kind: 'shortcut', target: 'local', title: 'Local files' },
  { id: 'pick-import', kind: 'shortcut', target: 'import', title: 'Import playlist' },
  { id: 'pick-history', kind: 'shortcut', target: 'history', title: 'Listening history' },
  { id: 'pick-search', kind: 'shortcut', target: 'search', title: 'Find music' },
];

/** A read-only projection. Empty shelves show navigation, never invented listening data. */
export function homeQuickPicks(playlists: Playlist[], preferredLanguages: string[], filter: HomePickFilter): HomePick[] {
  const recent: HomePick[] = [...playlists]
    .filter((playlist) => playlist.id !== 'liked')
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .map((playlist) => ({ id: `playlist:${playlist.id}`, kind: 'playlist', playlist, title: playlist.name }));
  const pickedLanguages = new Map<string, string>();
  for (const raw of preferredLanguages) {
    const value = raw.trim();
    const key = value.toLocaleLowerCase();
    if (key && key !== 'other' && !pickedLanguages.has(key)) pickedLanguages.set(key, value);
  }
  const languages: HomePick[] = [...pickedLanguages].map(([key, title]) => ({ id: `language:${key}`, kind: 'language', title }));
  const liked: HomePick = { id: 'liked', title: 'Liked Songs', kind: 'liked' };
  if (filter === 'Playlists') return [liked, ...recent.slice(0, 5)];
  if (filter === 'Languages') return languages.length ? languages.slice(0, 6) : [shortcuts[0]];
  const picks: HomePick[] = [liked];
  for (let i = 0; picks.length < 6 && (i < recent.length || i < languages.length); i++) {
    if (languages[i]) picks.push(languages[i]);
    if (recent[i] && picks.length < 6) picks.push(recent[i]);
  }
  return [...picks, ...shortcuts.filter((item) => languages.length === 0 || item.id !== 'pick-choose-languages')].slice(0, 6);
}
