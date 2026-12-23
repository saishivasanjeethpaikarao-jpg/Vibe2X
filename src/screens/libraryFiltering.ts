import type { Playlist, Track } from '../core/types';
import type { LibraryAlbum, LibraryArtist } from './libraryCollections';
import { playlistName } from '../core/playlistName';

/**
 * The rows Library shows, and the two ways it can narrow or reorder them.
 *
 * Kept as pure functions so the behaviour is testable without a renderer: the
 * screen builds the rows, this decides which survive a search and in what order
 * they come back.
 */
export type LibraryItem =
  | { kind: 'playlist'; playlist: Playlist }
  | { kind: 'artist'; artist: LibraryArtist }
  | { kind: 'album'; album: LibraryAlbum }
  | { kind: 'local'; track: Track; source: 'import' | 'local' }
  | { kind: 'scan' }
  | { kind: 'empty'; message: string };

export type LibrarySort = 'recent' | 'title' | 'artist';

export const LIBRARY_SORTS: { id: LibrarySort; label: string }[] = [
  { id: 'recent', label: 'Recent' },
  { id: 'title', label: 'Title' },
  { id: 'artist', label: 'Artist' },
];

/** Case- and space-insensitive so "  ar " finds "Arijit Singh". */
const fold = (value: string) => value.trim().toLowerCase();

function searchableText(item: LibraryItem): string {
  switch (item.kind) {
    case 'playlist': return `${playlistName(item.playlist)} ${item.playlist.creator ?? ''}`;
    case 'artist': return item.artist.name;
    case 'album': return `${item.album.name} ${item.album.artist}`;
    case 'local': return `${item.track.title} ${item.track.artist.name}`;
    default: return '';
  }
}

function sortKeys(item: LibraryItem): { title: string; artist: string } {
  switch (item.kind) {
    case 'playlist': return { title: fold(playlistName(item.playlist)), artist: fold(item.playlist.creator ?? '') };
    case 'artist': return { title: fold(item.artist.name), artist: fold(item.artist.name) };
    case 'album': return { title: fold(item.album.name), artist: fold(item.album.artist) };
    case 'local': return { title: fold(item.track.title), artist: fold(item.track.artist.name) };
    default: return { title: '', artist: '' };
  }
}

/** The scan button and placeholder rows are chrome, not library content. */
const isContent = (item: LibraryItem) => item.kind !== 'scan' && item.kind !== 'empty';

/**
 * Keep only the rows whose name, artist or creator contains the query.
 *
 * A search is a request for content, so the scan button and the "nothing here
 * yet" placeholders drop out while one is active: leaving them in would mean
 * showing a row that cannot match what was typed.
 */
export function filterLibraryItems(items: LibraryItem[], query: string): LibraryItem[] {
  const needle = fold(query);
  if (!needle) return items;
  return items.filter((item) => isContent(item) && fold(searchableText(item)).includes(needle));
}

/**
 * Reorder the content rows. 'recent' keeps whatever order the screen built
 * (pinned, then most recently changed); the other two sort by name, with the
 * second key breaking ties so equal titles keep a stable order.
 */
export function sortLibraryItems(items: LibraryItem[], sort: LibrarySort): LibraryItem[] {
  if (sort === 'recent') return items;
  const fixed = items.filter((item) => !isContent(item));
  const content = [...items.filter(isContent)].sort((a, b) => {
    const left = sortKeys(a);
    const right = sortKeys(b);
    const primary = sort === 'title'
      ? left.title.localeCompare(right.title) || left.artist.localeCompare(right.artist)
      : left.artist.localeCompare(right.artist) || left.title.localeCompare(right.title);
    return primary;
  });
  return [...fixed, ...content];
}
