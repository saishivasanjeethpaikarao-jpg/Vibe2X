import * as FileSystem from 'expo-file-system/legacy';
import { base64ToBytes, ByteReader, containerFromName, findEmbeddedArtwork } from './embeddedArtwork';

/**
 * Copies a cover out of an imported audio file and onto disk next to it.
 *
 * Returns the `file://` URI of the written image, or null when the file has no
 * artwork or its tags cannot be read. Only the picture bytes are read from the
 * audio file, so importing a large album does not pull whole tracks into memory.
 */
export type ArtworkFileSystem = {
  getInfoAsync: (uri: string, options?: { size?: boolean }) => Promise<{ exists: boolean; size?: number }>;
  readAsStringAsync: (uri: string, options: { encoding: 'base64'; position: number; length: number }) => Promise<string>;
  writeAsStringAsync: (uri: string, contents: string, options: { encoding: 'base64' }) => Promise<void>;
};

const fileSystem = FileSystem as unknown as ArtworkFileSystem;

export async function extractArtwork(
  audioUri: string,
  fileName: string,
  coverBasePath: string,
  deps: ArtworkFileSystem = fileSystem,
): Promise<string | null> {
  const container = containerFromName(fileName);
  if (!container) return null;
  if (typeof deps.getInfoAsync !== 'function' || typeof deps.readAsStringAsync !== 'function') return null;

  try {
    const info = await deps.getInfoAsync(audioUri, { size: true });
    const size = info.exists ? info.size ?? 0 : 0;
    if (size <= 0) return null;

    const reader: ByteReader = {
      size,
      read: async (offset, length) => {
        if (length <= 0) return new Uint8Array(0);
        const base64 = await deps.readAsStringAsync(audioUri, { encoding: 'base64', position: offset, length });
        return base64ToBytes(base64);
      },
    };

    const artwork = await findEmbeddedArtwork(reader, container);
    if (!artwork) return null;

    const coverUri = `${coverBasePath}.cover.${artwork.extension}`;
    const payload = await deps.readAsStringAsync(audioUri, {
      encoding: 'base64',
      position: artwork.offset,
      length: artwork.length,
    });
    if (!payload) return null;
    await deps.writeAsStringAsync(coverUri, payload, { encoding: 'base64' });
    return coverUri;
  } catch {
    return null;
  }
}
