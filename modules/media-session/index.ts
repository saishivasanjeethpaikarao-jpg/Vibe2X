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

/**
 * Status from the native player, in the shape the engine already understands.
 * Returns a no-op unsubscribe when the module is absent.
 */
export function onNativePlayerStatus(handler: (status: Record<string, unknown>) => void): () => void {
  try {
    const subscription = MediaSessionModule?.addListener('playerStatus', handler);
    return () => {
      try {
        subscription?.remove();
      } catch {
        // A subscription that is already gone needs no cleanup.
      }
    };
  } catch {
    return () => undefined;
  }
}

/**
 * Transport presses the card could not carry out itself.
 *
 * The native side answers play, pause, toggle, next and seek while it owns the
 * audio. Anything else, previous included, comes here so the app's own queue
 * handles it instead of the press disappearing.
 */
export function onNativeTransportCommand(handler: (command: string) => void): () => void {
  try {
    const subscription = MediaSessionModule?.addListener('transport', (event: { command?: string }) => {
      if (event?.command) handler(event.command);
    });
    return () => {
      try {
        subscription?.remove();
      } catch {
        // A subscription that is already gone needs no cleanup.
      }
    };
  } catch {
    return () => undefined;
  }
}

/** The native player, stage one. One track; the queue is still in JS. */
export function nativePlayerLoad(url: string, headers: Record<string, string>, startPositionMs: number, playWhenReady: boolean, trackId: string): boolean {
  try {
    return MediaSessionModule?.playerLoad(url, headers, startPositionMs, playWhenReady, trackId) ?? false;
  } catch {
    return false;
  }
}

export function nativePlayerSetNext(url: string, headers: Record<string, string>, trackId: string): boolean {
  try { return MediaSessionModule?.playerSetNext(url, headers, trackId) ?? false; } catch { return false; }
}

export function nativePlayerClearNext(): boolean {
  try { return MediaSessionModule?.playerClearNext() ?? false; } catch { return false; }
}

export function nativePlayerPlay(): boolean {
  try { return MediaSessionModule?.playerPlay() ?? false; } catch { return false; }
}

export function nativePlayerPause(): boolean {
  try { return MediaSessionModule?.playerPause() ?? false; } catch { return false; }
}

export function nativePlayerSeek(positionMs: number): boolean {
  try { return MediaSessionModule?.playerSeek(positionMs) ?? false; } catch { return false; }
}

export function nativePlayerStop(): boolean {
  try { return MediaSessionModule?.playerStop() ?? false; } catch { return false; }
}

export function nativePlayerSetVolume(volume: number): boolean {
  try { return MediaSessionModule?.playerSetVolume(volume) ?? false; } catch { return false; }
}

export function nativePlayerStatus(): Record<string, unknown> | null {
  try { return MediaSessionModule?.playerStatus() ?? null; } catch { return null; }
}
