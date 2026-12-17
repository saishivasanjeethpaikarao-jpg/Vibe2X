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
