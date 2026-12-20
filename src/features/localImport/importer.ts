import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Track } from '../../core/types';
import { LibraryService } from '../../services/LibraryService';
import { extractArtwork } from './artworkExtraction';
import { isAudioFile, PickedAudioFile, trackFromImportedFile, uniqueFileName } from './importFiles';

/** App-private folder. Files here survive restarts and are removed with the app. */
export const IMPORT_DIRECTORY = `${FileSystem.documentDirectory}imported-audio/`;

/**
 * Removes an imported track and its file. The record is dropped first so a
 * failed delete cannot leave a broken entry pointing at a missing file.
 */
export async function removeImportedTrack(
  id: string,
  del: typeof FileSystem.deleteAsync = FileSystem.deleteAsync,
): Promise<boolean> {
  const record = LibraryService.getImportedTracks().find((track) => track.id === id);
  const removed = await LibraryService.removeImportedTrack(id);
  if (removed && record?.audioUrl) {
    await del(record.audioUrl, { idempotent: true }).catch(() => undefined);
    // The cover was written beside the audio, so it goes with it.
    if (record.albumImageUrl?.startsWith(IMPORT_DIRECTORY)) {
      await del(record.albumImageUrl, { idempotent: true }).catch(() => undefined);
    }
  }
  return removed;
}

export type ImportOutcome = {
  imported: Track[];
  skipped: number;
  cancelled: boolean;
};

const safeName = (name: string) => name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(-120);

/**
 * Copies the picked files into app storage and records them in the library.
 * The copy is what makes them playable offline after the original is moved,
 * and it is why this is a real download rather than a pointer.
 */
export async function importAudioFiles(
  pick: typeof DocumentPicker.getDocumentAsync = DocumentPicker.getDocumentAsync,
  copy: typeof FileSystem.copyAsync = FileSystem.copyAsync,
  ensureDirectory: typeof FileSystem.makeDirectoryAsync = FileSystem.makeDirectoryAsync,
  readArtwork: typeof extractArtwork = extractArtwork,
): Promise<ImportOutcome> {
  const picked = await pick({ type: 'audio/*', multiple: true, copyToCacheDirectory: true });
  if (picked.canceled) return { imported: [], skipped: 0, cancelled: true };

  await ensureDirectory(IMPORT_DIRECTORY, { intermediates: true }).catch(() => undefined);
  const listDirectory = async (dir: string): Promise<string[]> => {
    try {
      return await FileSystem.readDirectoryAsync(dir);
    } catch {
      return [];
    }
  };

  const imported: Track[] = [];
  let skipped = 0;

  for (const asset of picked.assets) {
    if (!isAudioFile(asset.name, asset.mimeType ?? undefined)) {
      skipped += 1;
      continue;
    }
    // Two files both called "Track 1.mp3" are common in real libraries, and
    // this path used to overwrite the first with the second: one audio file
    // lost, one track instead of two. The VIEW-intent importer already solved
    // this; the picker did not.
    const taken = new Set(await listDirectory(IMPORT_DIRECTORY).catch(() => [] as string[]));
    const chosen = uniqueFileName(safeName(asset.name), (candidate) => taken.has(candidate));
    taken.add(chosen);
    const target = `${IMPORT_DIRECTORY}${chosen}`;
    try {
      await copy({ from: asset.uri, to: target });
    } catch {
      skipped += 1;
      continue;
    }
    const file: PickedAudioFile = {
      uri: asset.uri,
      name: asset.name,
      size: asset.size ?? undefined,
      mimeType: asset.mimeType ?? undefined,
    };
    // Artwork is read from the copy in app storage: the original may be gone
    // by the time the library draws this track again.
    const artworkUri = await readArtwork(target, asset.name, target).catch(() => null);
    imported.push(trackFromImportedFile(file, target, artworkUri));
  }

  if (imported.length) await LibraryService.addImportedTracks(imported);
  return { imported, skipped, cancelled: false };
}
