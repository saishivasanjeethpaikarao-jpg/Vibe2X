import * as FileSystem from 'expo-file-system';
import { LibraryService } from '../../services/LibraryService';
import { Track } from '../../core/types';
import { extractArtwork } from './artworkExtraction';
import { isAudioFile, trackFromImportedFile } from './importFiles';
import { IMPORT_DIRECTORY } from './importer';

const safeName = (name: string) => name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(-120);

/**
 * An audio file opened from Android - a VIEW intent, or a file manager handing
 * Vibe2X the default for audio - arrives as a content:// or file:// URI.
 *
 * It is copied into app storage exactly like a picked file, so it is in the
 * library and playable, rather than the app opening to Home and ignoring it.
 * Returns null for anything that is not an audio file, so a deep link is never
 * mistaken for one.
 */
export async function openAudioUri(
  uri: string,
  copy: typeof FileSystem.copyAsync = FileSystem.copyAsync,
  ensureDirectory: typeof FileSystem.makeDirectoryAsync = FileSystem.makeDirectoryAsync,
  readArtwork: typeof extractArtwork = extractArtwork,
): Promise<Track | null> {
  if (!uri || /^vibe2x(-spotify)?:/i.test(uri)) return null;
  if (!/^(content|file):/i.test(uri)) return null;

  const name = decodeURIComponent(uri.split('/').pop()?.split('?')[0] ?? '');
  if (!isAudioFile(name)) return null;

  await ensureDirectory(IMPORT_DIRECTORY, { intermediates: true }).catch(() => undefined);
  const target = `${IMPORT_DIRECTORY}${safeName(name)}`;
  try {
    await copy({ from: uri, to: target });
  } catch {
    return null;
  }

  const artworkUri = await readArtwork(target, name, target).catch(() => null);
  const track = trackFromImportedFile({ uri, name }, target, artworkUri);
  await LibraryService.addImportedTracks([track]);
  return track;
}
