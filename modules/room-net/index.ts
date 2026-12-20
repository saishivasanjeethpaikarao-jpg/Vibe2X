import RoomNetModule from './src/RoomNetModule';
import {
  RoomLookupResult,
  RoomNetEvents,
  RoomServerInfo,
  RoomServerOptions,
  RoomServerStats,
  RoomTrackRegistration,
} from './src/RoomNet.types';

export * from './src/RoomNet.types';
export { default as RoomNetModule } from './src/RoomNetModule';

/** True when this binary actually carries the room transport. */
export function isRoomNetAvailable(): boolean {
  return RoomNetModule != null;
}

/** Listen for transport events. Returns a no-op when the module is absent. */
export function onRoomNetEvent<K extends keyof RoomNetEvents>(name: K, handler: RoomNetEvents[K]): () => void {
  const module = RoomNetModule;
  if (!module) return () => undefined;
  try {
    const subscription = module.addListener(name, handler);
    return () => subscription.remove();
  } catch {
    return () => undefined;
  }
}

/** Open the room server. Throws with a readable message when it cannot bind. */
export async function startRoomServer(options: RoomServerOptions): Promise<RoomServerInfo> {
  const module = RoomNetModule;
  if (!module) throw new Error('This build has no room transport.');
  return module.startServer(options);
}

export async function stopRoomServer(): Promise<void> {
  try {
    await RoomNetModule?.stopServer();
  } catch {
    // A server that is already gone is not a failure.
  }
}

export function registerRoomTrack(options: RoomTrackRegistration): boolean {
  try {
    return RoomNetModule?.registerTrack(options) ?? false;
  } catch {
    return false;
  }
}

export function unregisterRoomTrack(id: string): void {
  try {
    RoomNetModule?.unregisterTrack(id);
  } catch {
    // best effort
  }
}

export function sendToGuest(clientId: string, text: string): boolean {
  try {
    return RoomNetModule?.send(clientId, text) ?? false;
  } catch {
    return false;
  }
}

export function broadcastToGuests(text: string): number {
  try {
    return RoomNetModule?.broadcast(text) ?? 0;
  } catch {
    return 0;
  }
}

export function disconnectGuest(clientId: string): void {
  try {
    RoomNetModule?.disconnect(clientId);
  } catch {
    // best effort
  }
}

export function roomServerPort(): number {
  try {
    return RoomNetModule?.serverPort() ?? 0;
  } catch {
    return 0;
  }
}

/** Every address this phone can be reached on, LAN and hotspot. */
export function localAddresses(): string[] {
  try {
    return RoomNetModule?.addresses() ?? [];
  } catch {
    return [];
  }
}

/** What the host server has actually served, for the room sheet. */
export function roomServerStats(): RoomServerStats | null {
  try {
    return RoomNetModule?.serverStats() ?? null;
  } catch {
    return null;
  }
}

/** Find a room by code on this network. Never throws. */
export async function lookupRoom(code: string, timeoutMs = 2600, lookupPort = 47779): Promise<RoomLookupResult> {
  const module = RoomNetModule;
  if (!module) return { found: false, reason: 'This build has no room transport.' };
  try {
    return await module.lookupRoom(code, lookupPort, timeoutMs);
  } catch (e) {
    return { found: false, reason: e instanceof Error ? e.message : 'lookup failed' };
  }
}
