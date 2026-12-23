import { describe, expect, it } from 'vitest';
import { filterLibraryItems, sortLibraryItems, type LibraryItem } from '../libraryFiltering';
import type { Playlist, Track } from '../../core/types';

const track = (title: string, artist: string): Track => ({
  id: `youtube:${title}`,
  title,
  artist: { id: artist, name: artist },
  albumImageUrl: '',
  duration: 200,
  provider: 'youtube',
  sourceId: title,
});

const playlist = (name: string, creator: string, pinned = false): Playlist => ({
  id: `playlist-${name}`,
  name,
  description: '',
  creator,
  coverImageUrl: '',
  tracks: [],
  createdAt: 0,
  updatedAt: 0,
  pinned,
});

const playlistRow = (name: string, creator: string): LibraryItem => ({ kind: 'playlist', playlist: playlist(name, creator) });
const artistRow = (name: string): LibraryItem => ({ kind: 'artist', artist: { name, image: '', count: 3 } });
const localRow = (title: string, artist: string): LibraryItem => ({ kind: 'local', track: track(title, artist), source: 'import' });

const titles = (items: LibraryItem[]) => items.map((item) => {
  switch (item.kind) {
    case 'playlist': return item.playlist.name;
    case 'artist': return item.artist.name;
    case 'album': return item.album.name;
    case 'local': return item.track.title;
    case 'scan': return 'scan';
    case 'empty': return `empty:${item.message}`;
  }
});

describe('library search', () => {
  const rows = [playlistRow('Late Night', 'Arena'), artistRow('Arijit Singh'), localRow('Kesariya', 'Arijit Singh')];

  it('matches a playlist by name and by creator, ignoring case and padding', () => {
    expect(titles(filterLibraryItems(rows, '  late '))).toEqual(['Late Night']);
    expect(titles(filterLibraryItems(rows, 'ARENA'))).toEqual(['Late Night']);
  });

  it('matches songs and artists on either the title or the artist name', () => {
    expect(titles(filterLibraryItems(rows, 'kesariya'))).toEqual(['Kesariya']);
    expect(titles(filterLibraryItems(rows, 'arijit'))).toEqual(['Arijit Singh', 'Kesariya']);
  });

  it('returns the rows untouched for an empty or whitespace-only query', () => {
    expect(filterLibraryItems(rows, '')).toBe(rows);
    expect(filterLibraryItems(rows, '   ')).toBe(rows);
  });

  it('drops the scan button and placeholder rows while a search is active', () => {
    const withChrome: LibraryItem[] = [{ kind: 'scan' }, { kind: 'empty', message: 'Nothing here yet.' }, ...rows];
    expect(titles(filterLibraryItems(withChrome, 'arijit'))).toEqual(['Arijit Singh', 'Kesariya']);
  });

  it('matches nothing when the query matches nothing', () => {
    expect(filterLibraryItems(rows, 'zzz')).toEqual([]);
  });
});

describe('library sort', () => {
  const rows = [playlistRow('Zebra', 'Arena'), artistRow('Arijit Singh'), localRow('Kesariya', 'Pritam'), playlistRow('Alpha', 'Zoya')];

  it('keeps the incoming order for recent', () => {
    expect(titles(sortLibraryItems(rows, 'recent'))).toEqual(['Zebra', 'Arijit Singh', 'Kesariya', 'Alpha']);
  });

  it('orders by title, then by artist as the tie-break', () => {
    expect(titles(sortLibraryItems(rows, 'title'))).toEqual(['Alpha', 'Arijit Singh', 'Kesariya', 'Zebra']);
  });

  it('orders by artist, falling back to title, and uses the playlist creator for playlists', () => {
    expect(titles(sortLibraryItems(rows, 'artist'))).toEqual(['Arijit Singh', 'Zebra', 'Kesariya', 'Alpha']);
  });

  it('keeps the scan button first and the placeholders out of the ordering', () => {
    const withChrome: LibraryItem[] = [{ kind: 'scan' }, { kind: 'empty', message: 'Nothing here yet.' }, ...rows];
    expect(titles(sortLibraryItems(withChrome, 'title'))[0]).toBe('scan');
    expect(titles(sortLibraryItems(withChrome, 'title')).filter((title) => title.startsWith('empty:'))).toHaveLength(1);
  });

  it('does not mutate the rows it was given', () => {
    const before = titles(rows);
    sortLibraryItems(rows, 'title');
    expect(titles(rows)).toEqual(before);
  });
});
