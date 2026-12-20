import { MAX_MEMBERS, MAX_QUEUE } from './constants';
import {
  Anchor,
  MemberPhase,
  MemberStatus,
  RoomLink,
  RoomMember,
  RoomState,
  RoomTrack,
  ServedTrack,
} from './types';

/**
 * The room protocol.
 *
 * Two directions, one message per line of JSON. Everything that arrives from
 * the network is parsed and clamped here, so no screen or controller ever
 * trusts a field it did not validate.
 */
export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_CHARS = 32_768;

export type GuestToHost =
  | { t: 'hello'; v: number; token: string; name: string; link: RoomLink }
  | { t: 'probe'; id: number; t0: number }
  | { t: 'ready'; rev: number }
  | { t: 'status'; rev: number; status: MemberStatus }
  | { t: 'bye' };

export type HostToGuest =
  | { t: 'welcome'; v: number; memberId: string; hostTimeMs: number; state: RoomState }
  | { t: 'probeReply'; id: number; t0: number; t1: number; t2: number }
  | { t: 'state'; state: RoomState }
  | { t: 'rejected'; reason: string };

export function serialize(message: GuestToHost | HostToGuest): string {
  return JSON.stringify(message);
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

function link(value: unknown): RoomLink {
  return value === 'wifi' || value === 'cellular' || value === 'none' ? value : 'unknown';
}

function phase(value: unknown): MemberPhase {
  if (value === 'joining' || value === 'ready' || value === 'playing' || value === 'buffering') return value;
  return 'stalled';
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function parseJson(textValue: string): Record<string, unknown> | null {
  if (typeof textValue !== 'string' || textValue.length > MAX_MESSAGE_CHARS) return null;
  try {
    return record(JSON.parse(textValue));
  } catch {
    return null;
  }
}

// ---- shared pieces ---------------------------------------------------------

function parseTrack(value: unknown): RoomTrack | null {
  const source = record(value);
  if (!source) return null;
  const id = text(source.id, 200);
  const title = text(source.title, 200);
  const artist = text(source.artist, 200);
  if (!id || !title || !artist) return null;
  return {
    id,
    title,
    artist,
    album: text(source.album, 200) ?? '',
    art: text(source.art, 500) ?? '',
    durationSec: clampNumber(finite(source.durationSec) ?? 0, 0, 24 * 3600),
    provider: text(source.provider, 40) ?? 'youtube',
    sourceId: text(source.sourceId, 200) ?? '',
  };
}

function parseServedTrack(value: unknown): ServedTrack | null {
  const track = parseTrack(value);
  const source = record(value);
  if (!track || !source) return null;
  const path = text(source.path, 200);
  if (!path || !path.startsWith('/t/')) return null;
  return {
    ...track,
    path,
    hash: text(source.hash, 80) ?? '',
    contentType: text(source.contentType, 80) ?? 'audio/mp4',
  };
}

function parseMember(value: unknown): RoomMember | null {
  const source = record(value);
  if (!source) return null;
  const id = text(source.id, 80);
  const name = text(source.name, 40);
  if (!id || !name) return null;
  return {
    id,
    name,
    role: source.role === 'host' ? 'host' : 'guest',
    joinedAtMs: finite(source.joinedAtMs) ?? 0,
    link: link(source.link),
    phase: phase(source.phase),
  };
}

function parseAnchor(value: unknown): Anchor | null {
  const source = record(value);
  if (!source) return null;
  const positionSec = finite(source.positionSec);
  const hostTimeMs = finite(source.hostTimeMs);
  if (positionSec === null || hostTimeMs === null) return null;
  return {
    positionSec: clampNumber(positionSec, 0, 24 * 3600),
    hostTimeMs,
    playing: source.playing === true,
  };
}

export function parseRoomState(value: unknown): RoomState | null {
  const source = record(value);
  if (!source) return null;
  const code = text(source.code, 8);
  const name = text(source.name, 40);
  const hostName = text(source.hostName, 40);
  const revision = finite(source.revision);
  const index = finite(source.index);
  const anchor = parseAnchor(source.anchor);
  if (!code || !name || !hostName || revision === null || index === null || !anchor) return null;

  const members: RoomMember[] = [];
  if (Array.isArray(source.members)) {
    for (const entry of source.members.slice(0, MAX_MEMBERS)) {
      const member = parseMember(entry);
      if (member) members.push(member);
    }
  }

  const queue: RoomTrack[] = [];
  if (Array.isArray(source.queue)) {
    for (const entry of source.queue.slice(0, MAX_QUEUE)) {
      const track = parseTrack(entry);
      if (track) queue.push(track);
    }
  }

  return {
    code,
    name,
    hostName,
    revision,
    members,
    queue,
    index: clampNumber(Math.round(index), -1, Math.max(0, queue.length - 1)),
    anchor,
    track: source.track == null ? null : parseServedTrack(source.track),
  };
}

function parseStatus(value: unknown): MemberStatus | null {
  const source = record(value);
  if (!source) return null;
  const measured = finite(source.measuredOffsetMs);
  if (measured === null) return null;
  return {
    measuredOffsetMs: clampNumber(measured, -60_000, 60_000),
    clockUncertaintyMs: clampNumber(finite(source.clockUncertaintyMs) ?? 0, 0, 30_000),
    trimMs: clampNumber(finite(source.trimMs) ?? 0, -2000, 2000),
    stalls: clampNumber(Math.round(finite(source.stalls) ?? 0), 0, 1000),
    positionSec: clampNumber(finite(source.positionSec) ?? 0, 0, 24 * 3600),
    playing: source.playing === true,
    buffering: source.buffering === true,
    link: link(source.link),
    audioError: text(source.audioError, 200),
  };
}

// ---- directions ------------------------------------------------------------

export function parseGuestMessage(raw: string): GuestToHost | null {
  const message = parseJson(raw);
  if (!message) return null;

  switch (message.t) {
    case 'hello': {
      const token = text(message.token, 80);
      const name = text(message.name, 40);
      const version = finite(message.v);
      if (!token || !name || version === null) return null;
      return { t: 'hello', v: version, token, name, link: link(message.link) };
    }
    case 'probe': {
      const id = finite(message.id);
      const t0 = finite(message.t0);
      if (id === null || t0 === null) return null;
      return { t: 'probe', id, t0 };
    }
    case 'ready': {
      const rev = finite(message.rev);
      if (rev === null) return null;
      return { t: 'ready', rev };
    }
    case 'status': {
      const rev = finite(message.rev);
      const status = parseStatus(message.status);
      if (rev === null || !status) return null;
      return { t: 'status', rev, status };
    }
    case 'bye':
      return { t: 'bye' };
    default:
      return null;
  }
}

export function parseHostMessage(raw: string): HostToGuest | null {
  const message = parseJson(raw);
  if (!message) return null;

  switch (message.t) {
    case 'welcome': {
      const memberId = text(message.memberId, 80);
      const hostTimeMs = finite(message.hostTimeMs);
      const version = finite(message.v);
      const state = parseRoomState(message.state);
      if (!memberId || hostTimeMs === null || version === null || !state) return null;
      return { t: 'welcome', v: version, memberId, hostTimeMs, state };
    }
    case 'probeReply': {
      const id = finite(message.id);
      const t0 = finite(message.t0);
      const t1 = finite(message.t1);
      const t2 = finite(message.t2);
      if (id === null || t0 === null || t1 === null || t2 === null) return null;
      return { t: 'probeReply', id, t0, t1, t2 };
    }
    case 'state': {
      const state = parseRoomState(message.state);
      if (!state) return null;
      return { t: 'state', state };
    }
    case 'rejected':
      return { t: 'rejected', reason: text(message.reason, 200) ?? 'The host refused this guest.' };
    default:
      return null;
  }
}
