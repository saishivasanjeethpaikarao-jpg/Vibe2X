import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { appErrorWithMessage } from '../../core/errors';
import { parsePlaylistFile } from './fileSource';
import { SourcePlaylist } from './types';

type Pick = typeof DocumentPicker.getDocumentAsync;
type Read = (uri: string) => Promise<string>;

/** System picker, then local-only read. A cancelled picker has no import side effects. */
export async function pickPlaylistFile(
  pick: Pick = DocumentPicker.getDocumentAsync,
  read: Read = (uri) => new File(uri).text()
): Promise<SourcePlaylist | null> {
  const result = await pick({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  if (asset.size && asset.size > 5_000_000) {
    throw appErrorWithMessage('invalid_playlist', 'This playlist file is too large. Use an export smaller than 5 MB.');
  }
  let contents: string;
  try {
    contents = asset.file ? await asset.file.text() : await read(asset.uri);
  } catch (error) {
    if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[playlist-import] FILE_READ', error instanceof Error ? error.name : 'unknown');
    throw appErrorWithMessage('invalid_playlist', 'Could not read that file from your device. Download it locally and try again.');
  }
  try {
    const started = Date.now();
    const parsed = parsePlaylistFile(asset.name, contents, { mimeType: asset.mimeType });
    if ((typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_IMPORT_QA_TIMING === '1') {
      console.info('[playlist-import] QA_PARSE', { elapsedMs: Date.now() - started, rows: parsed.tracks.length });
    }
    return parsed;
  } catch (error) {
    if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[playlist-import] PARSE', error instanceof Error ? error.name : 'unknown');
    throw error;
  }
}

/**
 * The whole export in one go.
 *
 * Exportify hands back one CSV per playlist plus Liked Songs, so the picker
 * accepts every file at once and they are merged into a single import: one
 * review, one save, instead of the same flow repeated playlist by playlist.
 */
export async function pickPlaylistFiles(
  pick: Pick = DocumentPicker.getDocumentAsync,
  read: Read = (uri) => new File(uri).text()
): Promise<SourcePlaylist | null> {
  const result = await pick({ type: '*/*', copyToCacheDirectory: true, multiple: true });
  if (result.canceled) return null;
  const assets = result.assets ?? [];
  if (!assets.length) return null;

  const parsed: SourcePlaylist[] = [];
  let firstError: unknown = null;
  for (const asset of assets) {
    try {
      if (asset.size && asset.size > 5_000_000) {
        throw appErrorWithMessage('invalid_playlist', 'This playlist file is too large. Use an export smaller than 5 MB.');
      }
      const contents = asset.file ? await asset.file.text() : await read(asset.uri);
      parsed.push(parsePlaylistFile(asset.name, contents, { mimeType: asset.mimeType }));
    } catch (error) {
      firstError = firstError ?? error;
    }
  }
  if (!parsed.length) {
    if (firstError) throw firstError;
    return null;
  }

  const seen = new Set<string>();
  const tracks: SourcePlaylist['tracks'] = [];
  let duplicateCount = 0;
  let unavailableCount = 0;
  for (const playlist of parsed) {
    unavailableCount += playlist.unavailableCount;
    duplicateCount += playlist.duplicateCount;
    for (const track of playlist.tracks) {
      const key = `${track.title.toLocaleLowerCase()}|${track.artists.join('|').toLocaleLowerCase()}|${(track.album ?? '').toLocaleLowerCase()}`;
      if (seen.has(key)) {
        duplicateCount++;
        continue;
      }
      seen.add(key);
      tracks.push({ ...track, position: tracks.length });
    }
  }
  if (!tracks.length) {
    if (firstError) throw firstError;
    return parsed[0];
  }

  const name =
    parsed.length === 1
      ? parsed[0].name
      : `Spotify export · ${parsed.length} files`;
  return {
    source: 'file',
    sourcePlaylistId: parsed.map((playlist) => playlist.sourcePlaylistId).join('+'),
    sourcePlaylistUrl: '',
    name,
    description: parsed.length === 1 ? parsed[0].description : `Merged from ${parsed.length} exported files`,
    creator: parsed[0].creator,
    tracks,
    unavailableCount,
    duplicateCount,
    declaredTrackCount: tracks.length + duplicateCount,
  };
}
