import { NativeModule, requireOptionalNativeModule } from 'expo';

import { MediaCardNativeState, MediaCardState } from './MediaSession.types';

declare class MediaSessionNativeModule extends NativeModule<{}> {
  isAvailable(): boolean;
  publish(state: MediaCardState): boolean;
  clear(): boolean;
  state(): MediaCardNativeState | null;
}

/**
 * Null when this binary does not contain the card, which is every build before
 * the module was added and Expo Go. Callers must fall back to the old path.
 */
export default requireOptionalNativeModule<MediaSessionNativeModule>('VibeMediaSession');
