import { Track } from '../core/types';

/** What the native card can do. Registered by the app, never imported here. */
export type MediaCardState = {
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

export function setNativeMediaCardEnabled(value: boolean): void {
  if (enabled === value) return;
  enabled = value;
  if (!value) api?.clear();
}

export function isNativeMediaCardEnabled(): boolean {
  return enabled;
}

/** The switch is only real when the binary carries the module. */
export function canUseNativeMediaCard(): boolean {
  return Boolean(api?.isAvailable());
}

export type MediaCardSource = {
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
  if (!source || !source.title) {
    api.clear();
    return true;
  }
  return api.publish(mediaCardState(source));
}

export function trackCardSource(
  track: Track | null,
  status: { isPlaying: boolean; position: number; duration: number },
  queue: { hasNext: boolean; hasPrevious: boolean }
): MediaCardSource | null {
  if (!track) return null;
  return {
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
