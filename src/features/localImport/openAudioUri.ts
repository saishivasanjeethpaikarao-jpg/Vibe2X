import * as FileSystem from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { LibraryService } from '../../services/LibraryService';
import { Track } from '../../core/types';
import { extractArtwork } from './artworkExtraction';
import { fileNameForUri, trackFromImportedFile, uniqueFileName } from './importFiles';
import { IMPORT_DIRECTORY } from './importer';

const safeName = (name: string) => name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(-120);

/**
 * The provider's MIME type for a content:// URI, when it can be read.
 *
 * A content provider often hands over an opaque id with no file name, so the
 * type is the only thing that says which container this is. The modern File
 * API reads it from the provider; the legacy copy path below does the copy,
 * because that is the one that opens a content URI through the resolver.
 */
async function mimeTypeOf(uri: string): Promise<string | undefined> {
  try {
    return new File(uri).type ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * An audio file opened from Android - a VIEW intent, or a file manager handing
 * Vibe2X the default for audio - arrives as a content:// or file:// URI.
 *
 * It is copied into app storage exactly like a picked file, so it is in the
 * library and playable, rather than the app opening to Home and ignoring it.
 * Returns null only for something that is positively not audio, so a deep link
 * is never mistaken for a file and a real file is never dropped.
 */
export async function openAudioUri(
  uri: string,
  copy: typeof FileSystem.copyAsync = FileSystem.copyAsync,
  ensureDirectory: typeof FileSystem.makeDirectoryAsync = FileSystem.makeDirectoryAsync,
  readArtwork: typeof extractArtwork = extractArtwork,
  listDirectory: typeof FileSystem.readDirectoryAsync = FileSystem.readDirectoryAsync,
): Promise<Track | null> {
  if (!uri || /^vibe2x(-spotify)?:/i.test(uri)) return null;
  if (!/^(content|file):/i.test(uri)) return null;

  const mimeType = await mimeTypeOf(uri);
  const fileName = fileNameForUri(uri, mimeType);
  if (!fileName) return null;

  await ensureDirectory(IMPORT_DIRECTORY, { intermediates: true }).catch(() => undefined);

  // Two files both called track.mp3 must not replace each other.
  const existing = new Set(await listDirectory(IMPORT_DIRECTORY).catch(() => [] as string[]));
  const target = `${IMPORT_DIRECTORY}${uniqueFileName(safeName(fileName), (candidate) => existing.has(candidate))}`;

  try {
    // The legacy copy opens a content:// URI through ContentResolver.
    await copy({ from: uri, to: target });
  } catch {
    return null;
  }

  const artworkUri = await readArtwork(target, fileName, target).catch(() => null);
  const track = trackFromImportedFile({ uri, name: fileName, mimeType }, target, artworkUri);
  await LibraryService.addImportedTracks([track]);
  return track;
}
