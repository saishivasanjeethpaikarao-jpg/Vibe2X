/**
 * The native player, as the app sees it.
 *
 * Registered by the app, never imported by the playback engine directly: the
 * native module pulls `expo` in, and the engine is loaded in tests and on web.
 * Every call is wrapped, so a binary without the module behaves exactly as it
 * does today.
 *
 * Stage one: one track. The queue still lives in JavaScript, and the switch
 * that chooses between this and expo-audio is off until the engine is moved
 * over in the next stage.
 */
type NativePlayerApi = {
  onStatus: (handler: (status: Record<string, unknown>) => void) => () => void;
  load: (url: string, headers: Record<string, string>, startPositionMs: number, playWhenReady: boolean, trackId: string) => boolean;
  setNext: (url: string, headers: Record<string, string>, trackId: string) => boolean;
  clearNext: () => boolean;
  play: () => boolean;
  pause: () => boolean;
  seek: (positionMs: number) => boolean;
  stop: () => boolean;
  setVolume: (volume: number) => boolean;
  status: () => Record<string, unknown> | null;
  onTransport?: (handler: (command: string) => void) => () => void;
};

let api: NativePlayerApi | null = null;

export function registerNativePlayer(next: NativePlayerApi | null): void {
  api = next;
}

export function hasNativePlayer(): boolean {
  return api !== null;
}

export function nativePlayerLoad(url: string, headers: Record<string, string>, startPositionMs: number, playWhenReady: boolean, trackId: string): boolean {
  try {
    return api?.load(url, headers, startPositionMs, playWhenReady, trackId) ?? false;
  } catch {
    return false;
  }
}

/**
 * Hand the player the next song before it is needed.
 *
 * This is what makes the transition native: when the current song ends the
 * player starts this one itself, whether or not Android has run JavaScript.
 */
export function nativePlayerSetNext(url: string, headers: Record<string, string>, trackId: string): boolean {
  try {
    return api?.setNext(url, headers, trackId) ?? false;
  } catch {
    return false;
  }
}

export function nativePlayerClearNext(): boolean {
  try {
    return api?.clearNext() ?? false;
  } catch {
    return false;
  }
}

export function nativePlayerPlay(): boolean {
  try {
    return api?.play() ?? false;
  } catch {
    return false;
  }
}

export function nativePlayerPause(): boolean {
  try {
    return api?.pause() ?? false;
  } catch {
    return false;
  }
}

export function nativePlayerSeek(positionMs: number): boolean {
  try {
    return api?.seek(positionMs) ?? false;
  } catch {
    return false;
  }
}

export function nativePlayerStop(): boolean {
  try {
    return api?.stop() ?? false;
  } catch {
    return false;
  }
}

export function nativePlayerSetVolume(volume: number): boolean {
  try {
    return api?.setVolume(volume) ?? false;
  } catch {
    return false;
  }
}

/**
 * The native player's status, mapped into the shape the engine already reads.
 *
 * One place, so the rest of the engine cannot tell which player is behind it.
 */
export function nativeStatusToEngineStatus(raw: Record<string, unknown> | null): {
  isLoaded: boolean;
  playing: boolean;
  isBuffering: boolean;
  didJustFinish: boolean;
  currentTime: number;
  duration: number;
} {
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  return {
    isLoaded: raw?.loaded === true,
    playing: raw?.playing === true,
    isBuffering: raw?.buffering === true,
    didJustFinish: raw?.ended === true,
    currentTime: number(raw?.positionMs) / 1000,
    duration: number(raw?.durationMs) / 1000,
  };
}

export function onNativePlayerStatus(handler: (status: Record<string, unknown>) => void): () => void {
  try {
    return api?.onStatus(handler) ?? (() => undefined);
  } catch {
    return () => undefined;
  }
}

/**
 * A card press the native side passed back to us.
 *
 * Play, pause, toggle, next and seek are answered inside the module while it
 * owns the audio, so what arrives here is a press it could not carry out,
 * previous above all.
 */
export function onNativeTransport(handler: (command: string) => void): () => void {
  try {
    return api?.onTransport?.(handler) ?? (() => undefined);
  } catch {
    return () => undefined;
  }
}

export function nativePlayerStatus(): Record<string, unknown> | null {
  try {
    return api?.status() ?? null;
  } catch {
    return null;
  }
}
