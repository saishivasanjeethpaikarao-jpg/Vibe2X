import { readJson, writeJson } from '../../core/storage';
import { logicalSongKey } from '../../core/logicalSong';
import { LibraryService } from '../../services/LibraryService';
import { LIBRARY_CHECKPOINT_KEY, LibraryImportCheckpoint, LibraryImportPorts } from './libraryImport';
import { LibraryCollection, spotifyLibraryReader } from './spotifyLibrary';
import { playlistImportEngine } from './runtime';

const EMPTY_CHECKPOINT: LibraryImportCheckpoint | null = null;

function uniquePlaylistName(base: string): string {
  const used = new Set(LibraryService.getPlaylists().map((playlist) => playlist.name.trim().toLocaleLowerCase()));
  const stem = base.trim() || 'Imported from Spotify';
  if (!used.has(stem.toLocaleLowerCase())) return stem;
  let suffix = 2;
  while (used.has(`${stem} (${suffix})`.toLocaleLowerCase())) suffix++;
  return `${stem} (${suffix})`;
}

/**
 * Wires the library import to the app: Spotify for the reading, the same
 * matching engine the playlist import uses, and LibraryService for the writing.
 *
 * The destination for saved songs is the liked list; every album and playlist
 * becomes its own playlist, named after the Spotify original. The set of keys
 * he already has is built once and kept current as the run appends, so a
 * second import finds its own work and adds nothing twice.
 */
export function libraryImportPorts(accountId: string): LibraryImportPorts {
  const known = new Set<string>();
  for (const track of LibraryService.getLiked()) known.add(logicalSongKey(track));
  for (const playlist of LibraryService.getPlaylists()) {
    for (const track of playlist.tracks) known.add(logicalSongKey(track));
  }

  const toSourcePlaylist = (collection: LibraryCollection, tracks: Parameters<LibraryImportPorts['match']>[0]) => ({
    source: 'spotify' as const,
    sourcePlaylistId: collection.id,
    sourcePlaylistUrl: collection.url ?? '',
    name: collection.name,
    description: '',
    creator: collection.creator,
    tracks,
    unavailableCount: 0,
    duplicateCount: 0,
  });

  return {
    accountId,
    collections: (signal) => spotifyLibraryReader.collections(signal),
    page: (collection, signal, offset) => spotifyLibraryReader.page(collection, signal, offset),
    match: (tracks, collection, signal) =>
      playlistImportEngine.matchMetadata(toSourcePlaylist(collection, tracks), signal),
    ensureDestination: async (collection) => {
      if (collection.kind === 'saved-tracks') return 'liked';
      const playlist = LibraryService.createPlaylist(uniquePlaylistName(collection.name), {
        description: 'Imported from Spotify',
        creator: collection.creator,
        source: { provider: 'spotify', browseId: collection.id },
      });
      return playlist.id;
    },
    append: async (destination, tracks) => {
      if (destination === 'liked') {
        for (const track of tracks) {
          if (!LibraryService.isLiked(track.id)) LibraryService.toggleLike(track);
          known.add(logicalSongKey(track));
        }
        return;
      }
      LibraryService.addToPlaylist(destination, tracks);
      for (const track of tracks) known.add(logicalSongKey(track));
    },
    hasTrack: (key) => known.has(key),
    load: () => readJson<LibraryImportCheckpoint | null>(LIBRARY_CHECKPOINT_KEY, EMPTY_CHECKPOINT),
    save: async (checkpoint) => {
      await writeJson(LIBRARY_CHECKPOINT_KEY, checkpoint);
    },
    clear: async () => {
      await writeJson(LIBRARY_CHECKPOINT_KEY, null);
    },
  };
}
