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
  load: (url: string, headers: Record<string, string>, startPositionMs: number, playWhenReady: boolean) => boolean;
  play: () => boolean;
  pause: () => boolean;
  seek: (positionMs: number) => boolean;
  stop: () => boolean;
  setVolume: (volume: number) => boolean;
  status: () => Record<string, unknown>;
};

let api: NativePlayerApi | null = null;

export function registerNativePlayer(next: NativePlayerApi | null): void {
  api = next;
}

export function hasNativePlayer(): boolean {
  return api !== null;
}

export function nativePlayerLoad(url: string, headers: Record<string, string>, startPositionMs: number, playWhenReady: boolean): boolean {
  try {
    return api?.load(url, headers, startPositionMs, playWhenReady) ?? false;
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

export function nativePlayerStatus(): Record<string, unknown> | null {
  try {
    return api?.status() ?? null;
  } catch {
    return null;
  }
}
