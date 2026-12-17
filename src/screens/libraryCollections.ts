import type { Track } from '../core/types';

export type LibraryArtist = { name: string; image: string; count: number };
export type LibraryAlbum = LibraryArtist & { artist: string };

/** Keep first-seen ordering so existing likes and playlist order win over recents. */
export function uniqueLibraryTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  return tracks.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

export function libraryCollections(tracks: Track[]) {
  const artists = new Map<string, LibraryArtist>();
  const albums = new Map<string, LibraryAlbum>();
  for (const track of uniqueLibraryTracks(tracks)) {
    const artist = artists.get(track.artist.name);
    if (artist) {
      artist.count++;
      artist.image ||= track.artist.imageUrl || track.albumImageUrl;
    } else {
      artists.set(track.artist.name, { name: track.artist.name, image: track.artist.imageUrl || track.albumImageUrl, count: 1 });
    }
    if (!track.album) continue;
    const key = JSON.stringify([track.album, track.artist.name]);
    const album = albums.get(key);
    if (album) {
      album.count++;
      album.image ||= track.albumImageUrl;
    } else {
      albums.set(key, { name: track.album, artist: track.artist.name, image: track.albumImageUrl, count: 1 });
    }
  }
  return {
    artists: [...artists.values()].sort((a, b) => b.count - a.count),
    albums: [...albums.values()].sort((a, b) => b.count - a.count),
  };
}

export function tracksInLibraryCollection(tracks: Track[], kind: 'artist' | 'album' | 'playlist', name: string, artist?: string) {
  if (kind === 'playlist') return [];
  return uniqueLibraryTracks(tracks).filter((track) => kind === 'artist'
    ? track.artist.name === name
    : track.album === name && track.artist.name === artist);
}
