import { describe, expect, it } from 'vitest';
import type { Track } from '../../core/types';
import { libraryCollections, tracksInLibraryCollection } from '../libraryCollections';

const track = (id: string, artist: string, album?: string): Track => ({
  id, title: id, artist: { id: artist, name: artist }, albumImageUrl: '', duration: 0, provider: 'local', sourceId: id, album,
});

describe('Library collection drill-down', () => {
  it('counts each saved track once across likes, playlists and recent history', () => {
    const a = track('a', 'A', 'Album');
    const b = track('b', 'A', 'Album');
    expect(libraryCollections([a, a, b, a]).artists).toMatchObject([{ name: 'A', count: 2 }]);
    expect(tracksInLibraryCollection([a, a, b], 'artist', 'A')).toEqual([a, b]);
  });

  it('keeps same-named albums by different artists separate', () => {
    const a = track('a', 'A', 'Album');
    const b = track('b', 'B', 'Album');
    const single = track('c', 'B');
    expect(libraryCollections([a, b, single]).albums).toMatchObject([
      { name: 'Album', artist: 'A', count: 1 }, { name: 'Album', artist: 'B', count: 1 },
    ]);
    expect(tracksInLibraryCollection([a, b, single], 'album', 'Album', 'B')).toEqual([b]);
  });
});
