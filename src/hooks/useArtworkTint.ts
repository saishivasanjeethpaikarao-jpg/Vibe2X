import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { averagePixels, tintFromArtwork } from '../theme/artworkTint';
import { sampleArtworkColor } from '../../modules/note-native';

const cache = new Map<string, string | null>();

/**
 * Web reads pixels through a canvas; Android decodes the cover in the app's own
 * native module. Both report null when the cover cannot be read, and the screen
 * keeps its flat ground. Nothing is invented from the file name.
 */
async function sampleOnWeb(uri: string): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.crossOrigin = 'anonymous';
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('artwork unavailable'));
    element.src = uri;
  });
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  return tintFromArtwork(averagePixels(data));
}

export async function sampleArtworkTint(uri: string | null | undefined): Promise<string | null> {
  if (!uri) return null;
  if (cache.has(uri)) return cache.get(uri) ?? null;
  let tint: string | null = null;
  try {
    tint = Platform.OS === 'web'
      ? await sampleOnWeb(uri)
      : tintFromArtwork(await sampleArtworkColor(uri));
  } catch {
    // A cover that cannot be read (cross-origin, corrupt, missing) leaves the flat screen.
    tint = null;
  }
  cache.set(uri, tint);
  return tint;
}

/** Tint for the current cover. Sampled once per URI and cached for the session. */
export function useArtworkTint(uri: string | null | undefined): string | null {
  const [tint, setTint] = useState<string | null>(() => (uri ? cache.get(uri) ?? null : null));
  useEffect(() => {
    let alive = true;
    if (!uri) {
      setTint(null);
      return () => { alive = false; };
    }
    const cached = cache.get(uri);
    if (cached !== undefined) {
      setTint(cached);
      return () => { alive = false; };
    }
    setTint(null);
    sampleArtworkTint(uri).then((value) => { if (alive) setTint(value); });
    return () => { alive = false; };
  }, [uri]);
  return tint;
}
