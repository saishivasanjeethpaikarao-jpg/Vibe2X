export type RoomRole = 'host' | 'guest';

export type RoomLink = 'wifi' | 'cellular' | 'none' | 'unknown';

export type MemberPhase = 'joining' | 'ready' | 'playing' | 'buffering' | 'stalled';

/** One song in the room's queue. Provider ids travel; stream URLs never do. */
export type RoomTrack = {
  id: string;
  title: string;
  artist: string;
  album: string;
  art: string;
  durationSec: number;
  provider: string;
  sourceId: string;
};

/** What a guest actually plays: a URL on the host, plus the file's hash. */
export type ServedTrack = RoomTrack & {
  /** Path on the host, e.g. /t/abc123. The guest prefixes the host address. */
  path: string;
  hash: string;
  contentType: string;
};

/**
 * Where the track was, on the host's clock.
 *
 * Positive `hostTimeMs` in the future means "not started yet": guests wait and
 * start together. That is the whole of the start mechanism.
 */
export type Anchor = {
  positionSec: number;
  hostTimeMs: number;
  playing: boolean;
};

export type RoomMember = {
  id: string;
  name: string;
  role: RoomRole;
  joinedAtMs: number;
  link: RoomLink;
  phase: MemberPhase;
};

/** What a guest reports about itself, once a second. All measured locally. */
export type MemberStatus = {
  /** The number that matters: actual position minus expected, in ms. */
  measuredOffsetMs: number;
  /** Clock offset error bound, rtt/2 of the best probe. */
  clockUncertaintyMs: number;
  /** This device's speaker/Bluetooth compensation. */
  trimMs: number;
  /** How many times this device has stalled since it joined. */
  stalls: number;
  positionSec: number;
  playing: boolean;
  buffering: boolean;
  link: RoomLink;
  /**
   * Why this device's player has no sound, when it has none. Null while it is
   * working. This is what turns "the guest is silent" into a diagnosis.
   */
  audioError: string | null;
};

export type RoomState = {
  code: string;
  name: string;
  hostName: string;
  revision: number;
  members: RoomMember[];
  queue: RoomTrack[];
  index: number;
  anchor: Anchor;
  track: ServedTrack | null;
};

/** A guest's live view of itself, for the readout. */
export type GuestReading = MemberStatus & {
  /** Whether the player has ever reported a position past the start. */
  started: boolean;
  /** Where the guest is fetching audio from, for the room sheet. */
  streamUrl: string | null;
  /** Host clock minus local monotonic clock, ms. */
  clockOffsetMs: number;
  /** The rate the guest is currently trimming with, 1 when none. */
  rate: number;
};
