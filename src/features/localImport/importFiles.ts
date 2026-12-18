import { Track } from '../../core/types';

/** A file the user picked from device storage. */
export type PickedAudioFile = {
  /** URI the picker returned. */
  uri: string;
  name: string;
  size?: number;
  mimeType?: string;
};

const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'm4b'];

/** "01 - Clair de lune.mp3" -> "Clair de lune". Never invents an artist. */
export function titleFromFileName(name: string): string {
  const withoutExtension = name.replace(/\.[^./\\]+$/, '');
  const withoutTrackNumber = withoutExtension.replace(/^\s*\d{1,3}\s*[-._)]\s*/, '');
  const cleaned = (withoutTrackNumber || withoutExtension).replace(/[_]+/g, ' ').trim();
  return cleaned || withoutExtension || name;
}

export function isAudioFile(name: string, mimeType?: string): boolean {
  if (mimeType?.startsWith('audio/')) return true;
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  return AUDIO_EXTENSIONS.includes(extension);
}

/** Stable id so re-importing the same file replaces rather than duplicates. */
export function importedTrackId(uri: string): string {
  let hash = 0;
  for (let index = 0; index < uri.length; index += 1) {
    hash = (hash * 31 + uri.charCodeAt(index)) | 0;
  }
  return `local:import:${(hash >>> 0).toString(36)}`;
}

export function trackFromImportedFile(file: PickedAudioFile, storedUri: string, artworkUri?: string | null): Track {
  const title = titleFromFileName(file.name);
  return {
    id: importedTrackId(storedUri),
    provider: 'local',
    sourceId: storedUri,
    title,
    // The file name is the only metadata we actually have; guessing an artist
    // from it would be invention, so the album line stays honest.
    artist: { id: 'unknown', name: 'Unknown artist' },
    // Cover art read out of the file at import time, when the file carries one.
    albumImageUrl: artworkUri ?? '',
    audioUrl: storedUri,
    duration: 0,
  };
}

const MIME_EXTENSION: Record<string, string> = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac',
  'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'audio/opus': 'opus',
};

/**
 * The file name behind a URI handed to us by Android.
 *
 * A content provider often returns an opaque id with no extension at all
 * (`content://media/external/audio/media/1234`), and those are real audio files
 * we must not throw away. Returns null only when the name positively says this
 * is something else.
 */
export function fileNameForUri(uri: string, mimeType?: string): string | null {
  const withoutQuery = uri.split(/[?#]/)[0] ?? '';
  const segment = decodeURIComponent(withoutQuery.split('/').pop() ?? '').trim();
  const hasExtension = /\.[^./\\]+$/.test(segment);
  if (segment && hasExtension) {
    return isAudioFile(segment, mimeType) ? segment : null;
  }
  if (mimeType?.startsWith('audio/')) {
    const extension = MIME_EXTENSION[mimeType] ?? 'audio';
    return segment ? `${segment}.${extension}` : `opened-audio.${extension}`;
  }
  // No usable name and no type: the manifest only routes audio to us, so keep
  // it under a stable name derived from the URI rather than dropping it.
  let hash = 0;
  for (let index = 0; index < uri.length; index += 1) hash = (hash * 31 + uri.charCodeAt(index)) | 0;
  return `opened-audio-${(hash >>> 0).toString(36)}`;
}

/** Never overwrite an earlier import: the second file with a name gets a suffix. */
export function uniqueFileName(name: string, taken: (candidate: string) => boolean): string {
  if (!taken(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  for (let copy = 2; copy < 1_000; copy += 1) {
    const candidate = `${base} (${copy})${extension}`;
    if (!taken(candidate)) return candidate;
  }
  return `${base} (${Date.now()})${extension}`;
}
