import { NativeModule, requireOptionalNativeModule } from 'expo';

import { MediaCardNativeState, MediaCardState } from './MediaSession.types';

declare class MediaSessionNativeModule extends NativeModule<{
  playerStatus: (status: Record<string, unknown>) => void;
  transport: (event: { command?: string }) => void;
}> {
  isAvailable(): boolean;
  publish(state: MediaCardState): boolean;
  clear(): boolean;
  state(): MediaCardNativeState | null;
  playerLoad(url: string, headers: Record<string, string>, startPositionMs: number, playWhenReady: boolean, trackId: string): boolean;
  playerSetNext(url: string, headers: Record<string, string>, trackId: string): boolean;
  playerClearNext(): boolean;
  playerPlay(): boolean;
  playerPause(): boolean;
  playerSeek(positionMs: number): boolean;
  playerStop(): boolean;
  playerSetVolume(volume: number): boolean;
  playerStatus(): Record<string, unknown>;
}

/**
 * Null when this binary does not contain the card, which is every build before
 * the module was added and Expo Go. Callers must fall back to the old path.
 *
 * The require is wrapped because a native module that exists but fails to
 * instantiate throws here, at import time, which is the app's launch path: a
 * broken card must never be able to stop the app opening.
 */
let loaded: MediaSessionNativeModule | null = null;
try {
  loaded = requireOptionalNativeModule<MediaSessionNativeModule>('VibeMediaSession');
} catch {
  loaded = null;
}
export default loaded;
