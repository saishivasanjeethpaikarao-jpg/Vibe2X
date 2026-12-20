import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';

import { registerRoomTrack, unregisterRoomTrack } from '../../modules/room-net';
import { Track } from '../core/types';
import { MusicService } from '../services/MusicService';

/**
 * The host's audio, from the internet to the room.
 *
 * A track is resolved once by the host's own resolver, downloaded once to the
 * cache, and then served from that file. The guests never touch the internet,
 * and every guest plays the same bytes.
 */
const ROOT = `${FileSystem.cacheDirectory ?? ''}vibe2x-rooms/`;

export type ServedFile = {
  /** Safe path segment used as /t/<id>. */
  id: string;
  /** Absolute filesystem path, without the file:// scheme. */
  path: string;
  /** Where the player can find it locally. */
  uri: string;
  size: number;
  contentType: string;
};

const EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/opus': 'opus',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/flac': 'flac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};

function extensionFor(mimeType: string | undefined, url: string): string {
  const known = mimeType ? EXTENSIONS[mimeType.split(';')[0].trim().toLowerCase()] : undefined;
  if (known) return known;
  const match = /\.([a-z0-9]{2,4})(?:[?#]|$)/i.exec(url);
  const guessed = match?.[1]?.toLowerCase();
  if (guessed && ['mp3', 'm4a', 'aac', 'opus', 'ogg', 'webm', 'flac', 'wav'].includes(guessed)) return guessed;
  return 'm4a';
}

async function ensureRoot(): Promise<void> {
  const info = await FileSystem.getInfoAsync(ROOT);
  if (!info.exists) await FileSystem.makeDirectoryAsync(ROOT, { intermediates: true });
}

/** A stable, filesystem-safe id for a track. */
export async function trackFileId(track: Track): Promise<string> {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, track.id);
  return digest.slice(0, 20);
}

/**
 * Resolve, download and publish one track.
 *
 * Throws with a readable message at the stage that failed, because the host
 * screen has to say which one it was.
 */
export async function serveTrack(track: Track): Promise<ServedFile> {
  await ensureRoot();

  const stream = await MusicService.resolveStream(track);
  if (!stream?.url) throw new Error('This phone could not find a playable stream for that song.');

  const id = await trackFileId(track);
  const extension = extensionFor(stream.mimeType, stream.url);
  const uri = `${ROOT}${id}.${extension}`;

  const existing = await FileSystem.getInfoAsync(uri);
  const existingSize = existing.exists && 'size' in existing ? Number(existing.size ?? 0) : 0;

  if (!existing.exists || existingSize <= 0) {
    const result = await FileSystem.downloadAsync(stream.url, uri, {
      headers: stream.headers ?? {},
    });
    if (result.status !== 200 && result.status !== 206) {
      throw new Error(`The host could not download that song (HTTP ${result.status}).`);
    }
  }

  const info = await FileSystem.getInfoAsync(uri);
  const size = info.exists && 'size' in info ? Number(info.size ?? 0) : 0;
  if (!size) throw new Error('The downloaded file was empty.');

  // The native server wants a filesystem path, not a URI.
  const path = uri.replace(/^file:\/\//, '');
  const registered = registerRoomTrack({
    id,
    path,
    contentType: stream.mimeType?.split(';')[0]?.trim() || 'audio/mp4',
  });
  if (!registered) throw new Error('This build could not open the room server.');

  return { id, path, uri, size, contentType: stream.mimeType ?? 'audio/mp4' };
}

export function stopServing(id: string): void {
  unregisterRoomTrack(id);
}

/** Nothing about a room outlives the room. */
export async function clearServedTracks(): Promise<void> {
  try {
    const info = await FileSystem.getInfoAsync(ROOT);
    if (info.exists) await FileSystem.deleteAsync(ROOT, { idempotent: true });
  } catch {
    // The cache is the system's to clean if this fails.
  }
}
