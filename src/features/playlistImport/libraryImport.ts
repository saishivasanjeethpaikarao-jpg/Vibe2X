import { Track } from '../../core/types';
import { logicalSongKey } from '../../core/logicalSong';
import { LibraryCollection } from './spotifyLibrary';
import { SourceTrack, SpotifyTrackMatch } from './types';

export const LIBRARY_CHECKPOINT_KEY = 'vibe2x:spotify:library-import';

export type LibraryImportProgress = {
  phase: 'listing' | 'importing' | 'done';
  collectionsTotal: number;
  collectionsDone: number;
  currentName?: string;
  loaded: number;
  total: number;
  added: number;
  needsReview: number;
  skipped: number;
  unavailable: number;
};

/**
 * Where a dropped import stopped.
 *
 * Written after every page, so a run that dies halfway resumes at the page it
 * reached and appends to the same playlists instead of starting a second copy.
 */
export type LibraryImportCheckpoint = {
  version: 1;
  accountId: string;
  collections: LibraryCollection[];
  index: number;
  offset: number;
  /** collection id -> the playlist (or 'liked') this run is filling. */
  destinations: Record<string, string>;
  /** Spotify track ids already handled, so a second run adds nothing twice. */
  addedSourceIds: string[];
  added: number;
  needsReview: number;
  skipped: number;
  unavailable: number;
  finished: boolean;
};

export type LibraryImportPorts = {
  accountId: string;
  collections(signal: AbortSignal): Promise<LibraryCollection[]>;
  page(
    collection: LibraryCollection,
    signal: AbortSignal,
    offset: number
  ): Promise<{ tracks: SourceTrack[]; nextOffset: number | null; total: number; unavailableCount: number }>;
  match(tracks: SourceTrack[], collection: LibraryCollection, signal: AbortSignal): Promise<SpotifyTrackMatch[]>;
  ensureDestination(collection: LibraryCollection): Promise<string>;
  append(destinationId: string, tracks: Track[]): Promise<void>;
  /** True when the track is already in his library. */
  hasTrack(logicalKey: string): boolean;
  load(): Promise<LibraryImportCheckpoint | null>;
  save(checkpoint: LibraryImportCheckpoint): Promise<void>;
  clear(): Promise<void>;
};

const cancelled = () => Object.assign(new Error('Import cancelled.'), { name: 'AbortError' });

export class LibraryImportRunner {
  async resume(ports: LibraryImportPorts): Promise<LibraryImportCheckpoint | null> {
    const checkpoint = await ports.load();
    if (!checkpoint) return null;
    if (checkpoint.accountId !== ports.accountId || checkpoint.finished) return null;
    return checkpoint;
  }

  async run(
    ports: LibraryImportPorts,
    signal: AbortSignal,
    onProgress?: (progress: LibraryImportProgress) => void
  ): Promise<LibraryImportCheckpoint> {
    let checkpoint = await this.resume(ports);
    if (!checkpoint) {
      const collections = await ports.collections(signal);
      checkpoint = {
        version: 1,
        accountId: ports.accountId,
        collections,
        index: 0,
        offset: 0,
        destinations: {},
        addedSourceIds: [],
        added: 0,
        needsReview: 0,
        skipped: 0,
        unavailable: 0,
        finished: false,
      };
      await ports.save(checkpoint);
    }

    const seen = new Set(checkpoint.addedSourceIds);
    const emit = (currentName?: string) =>
      onProgress?.({
        phase: checkpoint!.index >= checkpoint!.collections.length ? 'done' : 'importing',
        collectionsTotal: checkpoint!.collections.length,
        collectionsDone: checkpoint!.index,
        currentName,
        loaded: checkpoint!.added + checkpoint!.needsReview + checkpoint!.skipped,
        total: checkpoint!.collections.reduce((sum, collection) => sum + collection.total, 0),
        added: checkpoint!.added,
        needsReview: checkpoint!.needsReview,
        skipped: checkpoint!.skipped,
        unavailable: checkpoint!.unavailable,
      });

    while (checkpoint.index < checkpoint.collections.length) {
      if (signal.aborted) throw cancelled();
      const collection = checkpoint.collections[checkpoint.index];
      const page = await ports.page(collection, signal, checkpoint.offset);
      checkpoint.unavailable += page.unavailableCount;

      const fresh = page.tracks.filter((track) => !seen.has(track.sourceId));
      checkpoint.skipped += page.tracks.length - fresh.length;

      if (fresh.length) {
        const matches = await ports.match(fresh, collection, signal);
        const accepted: Track[] = [];
        for (const match of matches) {
          const track = match.confidence === 'HIGH' && match.reviewed ? match.selectedTrack : null;
          if (!track) {
            checkpoint.needsReview++;
            continue;
          }
          if (ports.hasTrack(logicalSongKey(track))) {
            checkpoint.skipped++;
            seen.add(match.source.sourceId);
            continue;
          }
          accepted.push(track);
          seen.add(match.source.sourceId);
        }
        if (accepted.length) {
          const destination = checkpoint.destinations[collection.id] ?? (await ports.ensureDestination(collection));
          checkpoint.destinations[collection.id] = destination;
          await ports.append(destination, accepted);
          checkpoint.added += accepted.length;
        }
      }

      checkpoint.addedSourceIds = [...seen];
      if (page.nextOffset === null) {
        checkpoint.index += 1;
        checkpoint.offset = 0;
      } else {
        checkpoint.offset = page.nextOffset;
      }
      await ports.save(checkpoint);
      emit(collection.name);
    }

    checkpoint.finished = true;
    await ports.save(checkpoint);
    emit();
    return checkpoint;
  }
}

export const libraryImportRunner = new LibraryImportRunner();
