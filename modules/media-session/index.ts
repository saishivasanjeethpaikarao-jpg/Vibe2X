import MediaSessionModule from './src/MediaSessionModule';
import { MediaCardNativeState, MediaCardState } from './src/MediaSession.types';

export * from './src/MediaSession.types';
export { default as MediaSessionModule } from './src/MediaSessionModule';

/** True when this binary actually carries the native card. */
export function isMediaSessionAvailable(): boolean {
  return MediaSessionModule != null;
}

/** Push one song's state onto the card. Returns false when nothing is running. */
export function publishMediaCard(state: MediaCardState): boolean {
  try {
    return MediaSessionModule?.publish(state) ?? false;
  } catch {
    return false;
  }
}

export function clearMediaCard(): boolean {
  try {
    return MediaSessionModule?.clear() ?? false;
  } catch {
    return false;
  }
}

/** What the card is showing right now, or null when the module is absent. */
export function readMediaCardState(): MediaCardNativeState | null {
  try {
    return MediaSessionModule?.state() ?? null;
  } catch {
    return null;
  }
}
