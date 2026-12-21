import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Local-first persistence. AsyncStorage is backed by localStorage on web and
 * by the platform key-value store on native, so one adapter covers both.
 *
 * Writes are debounced and coalesced per key: the player position updates
 * several times a second and must never turn into a storage write storm.
 */

const PREFIX = 'note:v1:';
const key = (k: string) => PREFIX + k;

const pending = new Map<string, unknown>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export async function readJson<T>(k: string, fallback: T): Promise<T> {
  try {
    // A debounced write that has not landed yet is still the freshest value.
    if (pending.has(k)) return pending.get(k) as T;

    const raw = await AsyncStorage.getItem(key(k));
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    // Corrupt or unreadable entry: fall back rather than break the app.
    return fallback;
  }
}

export async function writeJson(k: string, value: unknown): Promise<boolean> {
  try {
    pending.delete(k);
    await AsyncStorage.setItem(key(k), JSON.stringify(value));
    return true;
  } catch {
    // Keep the latest value pending so a later foreground/background flush can retry.
    pending.set(k, value);
    return false;
  }
}

/** Coalescing write. Repeated calls within `delayMs` collapse into one. */
export function writeJsonDebounced(k: string, value: unknown, delayMs = 800): void {
  pending.set(k, value);

  const existing = timers.get(k);
  if (existing) clearTimeout(existing);

  timers.set(
    k,
    setTimeout(() => {
      timers.delete(k);
      const v = pending.get(k);
      if (pending.has(k)) void writeJson(k, v);
    }, delayMs)
  );
}

const lastLanded = new Map<string, number>();

/**
 * A write that lands at least every `maxLagMs`, however often it is called.
 *
 * The playback position is saved once a second. A trailing debounce resets on
 * every call, so with a one second tick and a two second delay the write never
 * fires while the music plays: it only lands when playback stops or the app
 * says it is going to the background. An app killed from recents, or killed by
 * the system, therefore lost the position entirely and the song restarted from
 * zero. This writes on the leading edge and then at the interval boundary, so a
 * kill loses at most one interval and later calls cannot push the write back.
 */
export function writeJsonThrottled(k: string, value: unknown, maxLagMs = 2000): void {
  const now = Date.now();
  const last = lastLanded.get(k) ?? 0;
  const elapsed = now - last;

  if (elapsed >= maxLagMs) {
    lastLanded.set(k, now);
    pending.delete(k);
    void writeJson(k, value);
    return;
  }

  // The newest value is what will be written; the timer is set once and is not
  // pushed back by later calls.
  pending.set(k, value);
  if (timers.has(k)) return;

  const timer = setTimeout(() => {
    timers.delete(k);
    if (!pending.has(k)) return;
    const latest = pending.get(k);
    lastLanded.set(k, Date.now());
    void writeJson(k, latest);
  }, maxLagMs - elapsed);
  timers.set(k, timer);
}

/** Force every debounced write to land now (used on backgrounding). */
export async function flushWrites(): Promise<boolean> {
  const entries = [...pending.entries()];
  for (const [k, t] of timers) clearTimeout(t);
  timers.clear();
  const results = await Promise.all(entries.map(([k, v]) => writeJson(k, v)));
  return results.every(Boolean);
}

/** Flush one critical write without coupling success to unrelated queued data. */
export async function flushWrite(k: string): Promise<boolean> {
  const timer = timers.get(k);
  if (timer) clearTimeout(timer);
  timers.delete(k);
  if (!pending.has(k)) return true;
  return writeJson(k, pending.get(k));
}

export async function removeKey(k: string): Promise<void> {
  pending.delete(k);
  const t = timers.get(k);
  if (t) {
    clearTimeout(t);
    timers.delete(k);
  }
  try {
    await AsyncStorage.removeItem(key(k));
  } catch {
    /* best effort */
  }
}

export const STORAGE_KEYS = {
  likedTracks: 'liked',
  playlists: 'playlists',
  queue: 'queue',
  recentlyPlayed: 'recents',
  playbackState: 'playback',
  settings: 'settings',
  searchHistory: 'search-history',
  cache: 'cache',
  history: 'history',
  offlineDownloads: 'offline-downloads',
  localImports: 'local-imports',
  followedArtists: 'followed-artists',
} as const;
