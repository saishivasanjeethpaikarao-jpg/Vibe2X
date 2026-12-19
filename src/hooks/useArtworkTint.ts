import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { averagePixels, tintFromArtwork } from '../theme/artworkTint';
import { recordTintSample } from '../theme/tintDiagnostics';
import { sampleArtworkColorDetailed } from '../../modules/note-native';

const cache = new Map<string, string | null>();

function hostOf(uri: string): string | null {
  try {
    return new URL(uri).host;
  } catch {
    return null;
  }
}

/**
 * Web reads pixels through a canvas; Android decodes the cover in the app's own
 * native module. Both report why they got nothing, and the player keeps its
 * blurred cover regardless: the sampled colour is only the fallback.
 */
async function sampleOnWeb(uri: string): Promise<{ r: number; g: number; b: number }> {
  if (typeof document === 'undefined') throw new Error('no document');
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
  if (!context) throw new Error('no canvas context');
  context.drawImage(image, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const average = averagePixels(data);
  if (!average) throw new Error('no pixels read');
  return average;
}

export async function sampleArtworkTint(uri: string | null | undefined): Promise<string | null> {
  const source: 'native' | 'web' = Platform.OS === 'web' ? 'web' : 'native';
  if (!uri) {
    recordTintSample({ at: Date.now(), host: null, source, reason: 'no-artwork', colour: null, rgb: null, detail: null });
    return null;
  }
  if (cache.has(uri)) return cache.get(uri) ?? null;

  let tint: string | null = null;
  if (source === 'web') {
    try {
      const rgb = await sampleOnWeb(uri);
      tint = tintFromArtwork(rgb);
      recordTintSample({
        at: Date.now(), host: hostOf(uri), source, reason: tint ? 'ok' : 'rejected',
        colour: tint, rgb, detail: null,
      });
    } catch (error) {
      recordTintSample({
        at: Date.now(), host: hostOf(uri), source, reason: 'fetch-failed', colour: null, rgb: null,
        detail: error instanceof Error ? error.message : null,
      });
      tint = null;
    }
  } else {
    const sample = await sampleArtworkColorDetailed(uri);
    if (sample.ok) {
      const rgb = { r: sample.r, g: sample.g, b: sample.b };
      tint = tintFromArtwork(rgb);
      recordTintSample({
        at: Date.now(), host: hostOf(uri), source, reason: tint ? 'ok' : 'rejected',
        colour: tint, rgb, detail: null,
      });
    } else {
      recordTintSample({
        at: Date.now(), host: hostOf(uri), source, reason: sample.reason,
        colour: null, rgb: null, detail: sample.detail,
      });
      tint = null;
    }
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
