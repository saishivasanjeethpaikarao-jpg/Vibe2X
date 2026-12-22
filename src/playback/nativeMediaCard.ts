import { Track } from '../core/types';

/** What the native card can do. Registered by the app, never imported here. */
export type MediaCardState = {
  /** Which song this is; the card keys its item on this. */
  mediaId: string;
  title: string;
  artist: string;
  album: string;
  artworkUri: string | null;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  hasNext: boolean;
  hasPrevious: boolean;
};

export type MediaCardApi = {
  isAvailable: () => boolean;
  publish: (state: MediaCardState) => boolean;
  clear: () => boolean;
  state: () => { running: boolean; playing: boolean; positionMs: number; hasSession: boolean } | null;
};

/**
 * The playback engine must not import the native module: it is loaded in tests
 * and on web, and pulling `expo` in there breaks both. The app registers the
 * real thing once at startup, and everything below degrades to the old card
 * when nothing is registered.
 */
let api: MediaCardApi | null = null;

export function registerMediaCardApi(next: MediaCardApi | null): void {
  api = next;
}

/**
 * The switch, and the one place that decides which card is in charge.
 *
 * Off by default: the old card is untouched and keeps working. When it is on,
 * the expo-audio session must never be attached, or two cards fight over the
 * same notification and the one on screen is whichever posted last.
 */
let enabled = false;

/**
 * How the app saves "off" so the next launch does not try again. Registered by
 * the app, never imported here: the playback engine is loaded in tests and on
 * web, and pulling settings into it drags `expo` along.
 */
let persistOff: (() => void) | null = null;

export function registerNativeCardFailureHandler(next: (() => void) | null): void {
  persistOff = next;
}

/** Why the card turned itself off, in his words. Null when it has not. */
let failure: string | null = null;

export function getNativeCardFailure(): string | null {
  return failure;
}

export function clearNativeCardFailure(): void {
  failure = null;
}

/**
 * A card that cannot work must switch itself off, not take the app with it.
 *
 * This is the boundary the parent asked for: anything that throws on the way
 * to the native card, or that reports it could not start, turns the switch off
 * and persists that, so the next launch does not even try. The old card takes
 * over immediately, and the reason is kept for Settings.
 */
function failNativeCard(reason: unknown): void {
  const message = reason instanceof Error && reason.message ? reason.message : 'The native card could not start.';
  failure = message;
  enabled = false;
  try {
    persistOff?.();
  } catch {
    // If even that fails, the in-memory switch is still off.
  }
  try {
    api?.clear();
  } catch {
    // Nothing left to do: the card is already off.
  }
}

export function setNativeMediaCardEnabled(value: boolean): void {
  if (enabled === value) return;
  enabled = value;
  if (!value) {
    api?.clear();
    return;
  }
  // Turning it back on is him saying "try again". A reason recorded by an
  // earlier build should not sit under the switch looking like a live failure.
  failure = null;
}

export function isNativeMediaCardEnabled(): boolean {
  return enabled;
}

/**
 * The one decision about whether the card is in charge.
 *
 * It lived in two places before: the hook switched the card on when the native
 * player was playing, and then published only when the saved card switch said
 * on. On a phone where that switch had been saved off, the card was switched
 * on and never given a song, so the notification sat empty with "Not playing"
 * while the audio played. Both callers ask this now, so they cannot disagree.
 */
export function nativeCardWanted(
  settings: { nativeMediaCard?: boolean; nativePlayback?: boolean },
  cardFailure: string | null
): boolean {
  return settings.nativeMediaCard === true || (settings.nativePlayback === true && cardFailure === null);
}

/** The switch is only real when the binary carries the module. */
export function canUseNativeMediaCard(): boolean {
  return Boolean(api?.isAvailable());
}

export type MediaCardSource = {
  /** The song's identity, so the card can tell one song from the next. */
  mediaId?: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUri?: string | null;
  playing: boolean;
  position?: number;
  duration?: number;
  hasNext: boolean;
  hasPrevious: boolean;
};

/**
 * The state the card shows, built from what the app already knows.
 *
 * Seconds in, milliseconds out: the system counts in milliseconds and every
 * other part of this app counts in seconds, so the conversion lives here once
 * rather than at each call site.
 */
export function mediaCardState(source: MediaCardSource): MediaCardState {
  const seconds = (value: number | undefined) => (Number.isFinite(value) && (value as number) > 0 ? (value as number) : 0);
  return {
    mediaId: source.mediaId ?? '',
    title: source.title ?? '',
    artist: source.artist ?? '',
    album: source.album ?? '',
    artworkUri: source.artworkUri ?? null,
    playing: Boolean(source.playing),
    positionMs: Math.round(seconds(source.position) * 1000),
    durationMs: Math.round(seconds(source.duration) * 1000),
    hasNext: Boolean(source.hasNext),
    hasPrevious: Boolean(source.hasPrevious),
  };
}

/** True when the card is showing what we last pushed. */
export function cardIsInSync(expected: MediaCardState): boolean {
  const actual = api?.state() ?? null;
  if (!actual) return false;
  return actual.running && actual.playing === expected.playing && Math.abs(actual.positionMs - expected.positionMs) < 3000;
}

/** Push state to the card, if the switch is on and the module exists. */
export function publishNativeCard(source: MediaCardSource | null): boolean {
  if (!enabled || !api?.isAvailable()) return false;
  try {
    if (!source || !source.title) {
      api.clear();
      return true;
    }
    const published = api.publish(mediaCardState(source));
    if (!published) failNativeCard(new Error('The native card did not accept the song.'));
    return published;
  } catch (error) {
    failNativeCard(error);
    return false;
  }
}

export function trackCardSource(
  track: Track | null,
  status: { isPlaying: boolean; position: number; duration: number },
  queue: { hasNext: boolean; hasPrevious: boolean }
): MediaCardSource | null {
  if (!track) return null;
  return {
    mediaId: track.id,
    title: track.title,
    artist: track.artist?.name ?? '',
    album: track.album ?? '',
    artworkUri: track.albumImageUrl || null,
    playing: status.isPlaying,
    position: status.position,
    duration: status.duration || track.duration || 0,
    hasNext: queue.hasNext,
    hasPrevious: queue.hasPrevious,
  };
}
