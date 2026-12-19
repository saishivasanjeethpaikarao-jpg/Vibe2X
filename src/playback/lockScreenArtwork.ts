import * as FileSystem from 'expo-file-system/legacy';

/**
 * A cover the system media card can actually load.
 *
 * The media card and the lock screen are drawn by Android, and they fetch the
 * artwork in their own process. A remote https URL often never arrives there,
 * which is what leaves the card without a picture. A file URI in the app's own
 * cache always loads, so the cover is fetched once and reused.
 */
const ART_DIR = `${FileSystem.cacheDirectory ?? ''}vibe2x-art/`;

function fileNameFor(url: string): string {
  // Cheap stable key: the URL without its query, hashed by simple accumulation.
  let hash = 0;
  for (let index = 0; index < url.length; index += 1) {
    hash = (hash * 31 + url.charCodeAt(index)) | 0;
  }
  return `${Math.abs(hash).toString(36)}.jpg`;
}

export async function localArtworkUri(remoteUrl: string | undefined | null): Promise<string | undefined> {
  const url = (remoteUrl ?? '').trim();
  if (!url) return undefined;
  if (url.startsWith('file://')) return url;
  if (!/^https?:\/\//i.test(url)) return url;

  try {
    const dir = await FileSystem.getInfoAsync(ART_DIR);
    if (!dir.exists) await FileSystem.makeDirectoryAsync(ART_DIR, { intermediates: true });
    const target = `${ART_DIR}${fileNameFor(url)}`;
    const existing = await FileSystem.getInfoAsync(target);
    if (existing.exists && (existing.size ?? 0) > 0) return target;
    const downloaded = await FileSystem.downloadAsync(url, target);
    if (downloaded.status === 200) return target;
    return url;
  } catch {
    // Best effort: the remote URL is what we had before.
    return url;
  }
}
