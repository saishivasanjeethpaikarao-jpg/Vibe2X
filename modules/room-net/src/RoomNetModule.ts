import { NativeModule, requireOptionalNativeModule } from 'expo';

import {
  RoomLookupResult,
  RoomNetEvents,
  RoomServerInfo,
  RoomServerOptions,
  RoomServerStats,
  RoomTrackRegistration,
} from './RoomNet.types';

declare class RoomNetNativeModule extends NativeModule<RoomNetEvents> {
  isAvailable(): boolean;
  startServer(options: RoomServerOptions): Promise<RoomServerInfo>;
  stopServer(): Promise<boolean>;
  registerTrack(options: RoomTrackRegistration): boolean;
  unregisterTrack(id: string): boolean;
  clearTracks(): boolean;
  send(clientId: string, text: string): boolean;
  broadcast(text: string): number;
  disconnect(clientId: string): boolean;
  clientCount(): number;
  serverPort(): number;
  addresses(): string[];
  lookupRoom(code: string, lookupPort: number, timeoutMs: number): Promise<RoomLookupResult>;
  serverStats(): RoomServerStats;
}

/**
 * Null when this binary does not carry the room transport, which is every
 * build before the module was added, Expo Go, and iOS. Callers must degrade to
 * "rooms need an Android build" rather than crash.
 *
 * Wrapped because a native module that exists but fails to instantiate throws
 * here, at import time, which is the app's launch path.
 */
let loaded: RoomNetNativeModule | null = null;
try {
  loaded = requireOptionalNativeModule<RoomNetNativeModule>('VibeRoomNet');
} catch {
  loaded = null;
}
export default loaded;
