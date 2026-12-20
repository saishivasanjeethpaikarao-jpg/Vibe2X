import {
  broadcastToGuests,
  disconnectGuest,
  localAddresses,
  onRoomNetEvent,
  roomServerStats,
  sendToGuest,
  startRoomServer,
  stopRoomServer,
} from '../../modules/room-net';
import { Track } from '../core/types';
import { Emitter } from './emitter';
import { EXTENSION_MS, MAX_MEMBERS, MEMBER_SILENCE_MS, PRE_ROLL_MS } from './constants';
import { clearServedTracks, serveTrack, stopServing } from './hostAudio';
import { buildInvite, chooseHostAddress, isPrivateIPv4 } from './invite';
import { PROTOCOL_VERSION, parseGuestMessage, serialize } from './protocol';
import { generateRoomCode, generateRoomToken } from './roomCode';
import { Anchor, MemberStatus, RoomMember, RoomState, RoomTrack, ServedTrack } from './types';

/**
 * The host: the room, the clock and the audio server, in one object.
 *
 * The host does not own a queue of its own. It mirrors the player the host is
 * already using, which is the queue the person can see: a track change, a
 * pause or a seek in the app becomes a new anchor for the room. That keeps
 * this class out of the playback code entirely.
 */
export type HostPhase = 'idle' | 'starting' | 'live' | 'error';

export type HostSnapshot = {
  phase: HostPhase;
  error: string | null;
  code: string;
  roomName: string;
  hostName: string;
  port: number;
  addresses: string[];
  invite: string | null;
  members: RoomMember[];
  readings: Record<string, MemberStatus>;
  queue: RoomTrack[];
  index: number;
  track: ServedTrack | null;
  anchor: Anchor | null;
  preparing: boolean;
  revision: number;
  /** What the host's server has actually served, for diagnosis. */
  served: { requests: number; bytes: number; lastStatus: number; notFound: number } | null;
};

export const EMPTY_HOST_SNAPSHOT: HostSnapshot = {
  phase: 'idle',
  error: null,
  code: '',
  roomName: '',
  hostName: '',
  port: 0,
  addresses: [],
  invite: null,
  members: [],
  readings: {},
  queue: [],
  index: -1,
  track: null,
  anchor: null,
  preparing: false,
  revision: 0,
  served: null,
};

type MemberRecord = RoomMember & { clientId: string; lastSeenMs: number };

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export class HostRoom {
  readonly updates = new Emitter<HostSnapshot>();

  private snapshot: HostSnapshot = { ...EMPTY_HOST_SNAPSHOT };
  private token = '';
  private members = new Map<string, MemberRecord>();
  private clientToMember = new Map<string, string>();
  private readings: Record<string, MemberStatus> = {};
  private ready = new Set<string>();
  private served = new Map<string, ServedTrack>();
  private unsubscribers: (() => void)[] = [];
  private extensionTimer: ReturnType<typeof setTimeout> | null = null;
  private sweeper: ReturnType<typeof setInterval> | null = null;
  private extendedForRevision = -1;
  private preparing: string | null = null;

  get state(): HostSnapshot {
    return this.snapshot;
  }

  async start(options: { hostName: string; roomName: string; queue: Track[]; index: number }): Promise<void> {
    if (this.snapshot.phase === 'live') return;
    this.patch({ phase: 'starting', error: null });

    const code = generateRoomCode();
    this.token = generateRoomToken();

    try {
      let info;
      try {
        info = await startRoomServer({
          port: 47777,
          roomCode: code,
          roomName: options.roomName || 'Room',
          token: this.token,
        });
      } catch {
        // 47777 taken by something else on this phone: let the OS choose.
        info = await startRoomServer({
          port: 0,
          roomCode: code,
          roomName: options.roomName || 'Room',
          token: this.token,
        });
      }

      const addresses = info.addresses.length ? info.addresses : localAddresses();
      const host = chooseHostAddress(addresses);
      // A phone has more than one address, and a guest cannot know which one
      // it can reach. The invite carries all of them.
      const others = addresses.filter((address) => address !== host && isPrivateIPv4(address));
      const invite = host
        ? buildInvite({
          code,
          host,
          hosts: [host, ...others],
          port: info.port,
          token: this.token,
          name: options.roomName || 'Room',
        })
        : null;

      this.subscribe();

      this.patch({
        phase: 'live',
        code,
        roomName: options.roomName || 'Room',
        hostName: options.hostName,
        port: info.port,
        addresses,
        invite,
        queue: options.queue.map(toRoomTrack),
        index: options.index,
        revision: 1,
      });

      if (!host) {
        this.patch({
          error: 'This phone has no local address. Join a Wi-Fi network or turn on the hotspot.',
        });
      }

      this.sweeper = setInterval(() => this.sweep(), 2000);
    } catch (e) {
      // Leave the error on screen; only the socket is cleaned up here.
      await stopRoomServer().catch(() => undefined);
      this.patch({
        phase: 'error',
        error: e instanceof Error ? e.message : 'The room server could not start.',
      });
    }
  }

  async stop(): Promise<void> {
    this.unsubscribe();
    if (this.extensionTimer) {
      clearTimeout(this.extensionTimer);
      this.extensionTimer = null;
    }
    if (this.sweeper) {
      clearInterval(this.sweeper);
      this.sweeper = null;
    }
    await stopRoomServer();
    await clearServedTracks();
    this.members.clear();
    this.clientToMember.clear();
    this.readings = {};
    this.ready.clear();
    this.served.clear();
    this.preparing = null;
    this.patch({ ...EMPTY_HOST_SNAPSHOT });
  }

  /**
   * Follow the host's own player.
   *
   * Called whenever the app's player reports a change. A different track, a
   * play/pause flip, or a jump in position each become a new anchor; ordinary
   * progress does not.
   */
  async mirror(options: {
    track: Track | null;
    queue: Track[];
    index: number;
    positionSec: number;
    playing: boolean;
  }): Promise<void> {
    if (this.snapshot.phase !== 'live') return;

    const { track } = options;
    if (!track) {
      this.patch({ queue: options.queue.map(toRoomTrack), index: options.index });
      return;
    }

    const current = this.snapshot.track;
    const sameTrack = current?.id === track.id;

    if (!sameTrack) {
      // One download at a time: the mirror polls, and a poll during a
      // download must not start a second one.
      if (this.preparing === track.id) return;
      await this.announce(track, options.queue, options.index, 0);
      return;
    }

    const anchor = this.snapshot.anchor;
    if (!anchor) return;

    const hostNow = now();
    const expected = anchor.playing
      ? anchor.positionSec + (hostNow - anchor.hostTimeMs) / 1000
      : anchor.positionSec;

    const pauseFlipped = anchor.playing !== options.playing;
    // The host's own buffer stall is a jump the guests must follow, or the
    // room would sit on the timeline while the host drifts behind it.
    const jumped = Math.abs(options.positionSec - expected) > 1;

    if (pauseFlipped) {
      this.setAnchor(
        options.playing
          ? { positionSec: options.positionSec, hostTimeMs: hostNow + 1200, playing: true }
          : { positionSec: options.positionSec, hostTimeMs: hostNow, playing: false }
      );
      return;
    }

    if (jumped) {
      this.setAnchor({
        positionSec: options.positionSec,
        hostTimeMs: hostNow + 800,
        playing: anchor.playing,
      });
      return;
    }

    if (options.queue.length !== this.snapshot.queue.length) {
      this.patch({ queue: options.queue.map(toRoomTrack), index: options.index });
      this.broadcastState();
    }
  }

  /** Play a track in the room: download it once, then start everyone together. */
  async announce(track: Track, queue: Track[], index: number, positionSec: number): Promise<void> {
    if (this.snapshot.phase !== 'live') return;

    this.preparing = track.id;
    this.patch({
      preparing: true,
      error: null,
      queue: queue.map(toRoomTrack),
      index,
    });

    try {
      const file = await serveTrack(track);
      const served: ServedTrack = {
        ...toRoomTrack(track),
        path: `/t/${file.id}`,
        hash: `${file.size.toString(36)}-${file.id}`,
        contentType: file.contentType,
      };
      this.served.set(track.id, served);

      // Nothing else needs to stay on the server.
      for (const [id, other] of this.served) {
        if (id !== track.id && !queue.some((entry) => entry.id === id)) {
          stopServing(other.path.replace('/t/', ''));
          this.served.delete(id);
        }
      }

      this.ready.clear();
      this.extendedForRevision = -1;
      this.preparing = null;
      this.patch({ preparing: false, track: served });
      this.setAnchor({
        positionSec: Math.max(0, positionSec),
        hostTimeMs: now() + PRE_ROLL_MS,
        playing: true,
      });
      this.scheduleExtensionCheck();
    } catch (e) {
      this.preparing = null;
      this.patch({
        preparing: false,
        error: e instanceof Error ? e.message : 'That song could not be prepared for the room.',
      });
    }
  }

  /** The host started the click track: same timeline, different source. */
  async announceClick(positionSec = 0): Promise<void> {
    if (this.snapshot.phase !== 'live') return;
    const served: ServedTrack = {
      id: 'click',
      title: 'Sync test',
      artist: 'Vibe2X',
      album: '',
      art: '',
      durationSec: 12,
      provider: 'local',
      sourceId: 'click',
      path: '/t/click',
      hash: 'click',
      contentType: 'audio/wav',
    };
    this.ready.clear();
    this.extendedForRevision = -1;
    this.patch({ track: served });
    this.setAnchor({ positionSec, hostTimeMs: now() + PRE_ROLL_MS, playing: true });
    this.scheduleExtensionCheck();
  }

  clearError(): void {
    this.patch({ error: null });
  }

  // ---- internals -----------------------------------------------------------

  private setAnchor(anchor: Anchor): void {
    this.patch({ anchor, revision: this.snapshot.revision + 1 });
    this.broadcastState();
  }

  private scheduleExtensionCheck(): void {
    if (this.extensionTimer) clearTimeout(this.extensionTimer);
    this.extensionTimer = setTimeout(() => {
      this.extensionTimer = null;
      const guests = this.guestCount();
      const revision = this.snapshot.revision;
      if (guests === 0) return;
      if (this.ready.size >= guests) return;
      if (this.extendedForRevision === revision) return;

      // One extension, once. After that the room starts without the laggard.
      this.extendedForRevision = revision;
      const anchor = this.snapshot.anchor;
      if (!anchor || !anchor.playing) return;
      this.setAnchor({ ...anchor, hostTimeMs: anchor.hostTimeMs + EXTENSION_MS });
    }, Math.max(250, PRE_ROLL_MS - 500));
  }

  private guestCount(): number {
    return this.snapshot.members.filter((member) => member.role === 'guest').length;
  }

  private subscribe(): void {
    this.unsubscribers.push(
      onRoomNetEvent('clientConnected', () => {
        // A guest says hello before it means anything; nothing to do yet.
      }),
      onRoomNetEvent('clientDisconnected', ({ clientId }) => {
        const memberId = this.clientToMember.get(clientId);
        if (!memberId) return;
        this.clientToMember.delete(clientId);
        const member = this.members.get(memberId);
        if (member) {
          member.phase = 'stalled';
          member.lastSeenMs = now();
        }
        this.ready.delete(memberId);
        this.publishMembers();
      }),
      onRoomNetEvent('clientMessage', ({ clientId, text }) => this.handleMessage(clientId, text)),
      onRoomNetEvent('serverError', ({ message }) => {
        this.patch({ error: `Room server: ${message}` });
      })
    );
  }

  private unsubscribe(): void {
    for (const off of this.unsubscribers) off();
    this.unsubscribers = [];
  }

  private handleMessage(clientId: string, raw: string): void {
    const message = parseGuestMessage(raw);
    if (!message) return;

    const memberId = this.clientToMember.get(clientId);
    if (memberId) {
      const member = this.members.get(memberId);
      if (member) member.lastSeenMs = now();
    }

    switch (message.t) {
      case 'hello': {
        if (memberId) return;
        if (message.token !== this.token) {
          this.send(clientId, { t: 'rejected', reason: 'This invite does not match the room.' });
          disconnectGuest(clientId);
          return;
        }
        if (this.guestCount() >= MAX_MEMBERS) {
          this.send(clientId, { t: 'rejected', reason: 'This room is full.' });
          disconnectGuest(clientId);
          return;
        }
        if (message.v !== PROTOCOL_VERSION) {
          this.send(clientId, { t: 'rejected', reason: 'This version of Vibe2X cannot join that room.' });
          disconnectGuest(clientId);
          return;
        }

        const id = `m${this.members.size + 1}`;
        const record: MemberRecord = {
          id,
          name: message.name.slice(0, 40) || 'Guest',
          role: 'guest',
          joinedAtMs: now(),
          link: message.link,
          phase: 'joining',
          clientId,
          lastSeenMs: now(),
        };
        this.members.set(id, record);
        this.clientToMember.set(clientId, id);
        this.publishMembers();

        this.send(clientId, {
          t: 'welcome',
          v: PROTOCOL_VERSION,
          memberId: id,
          hostTimeMs: now(),
          state: this.buildState(),
        });
        return;
      }

      case 'probe': {
        // Both host timestamps are taken here, inside one handler.
        const t1 = now();
        const t2 = now();
        this.send(clientId, { t: 'probeReply', id: message.id, t0: message.t0, t1, t2 });
        return;
      }

      case 'ready': {
        if (!memberId) return;
        this.ready.add(memberId);
        const member = this.members.get(memberId);
        if (member && member.phase === 'joining') member.phase = 'ready';
        this.publishMembers();
        return;
      }

      case 'status': {
        if (!memberId) return;
        this.readings[memberId] = message.status;
        const member = this.members.get(memberId);
        if (member) {
          member.phase = message.status.buffering
            ? 'buffering'
            : message.status.playing
              ? 'playing'
              : 'ready';
          member.link = message.status.link;
        }
        this.publishMembers();
        return;
      }

      case 'bye': {
        if (!memberId) return;
        this.removeMember(memberId);
        return;
      }
    }
  }

  private removeMember(memberId: string): void {
    const member = this.members.get(memberId);
    if (!member) return;
    this.members.delete(memberId);
    this.clientToMember.delete(member.clientId);
    delete this.readings[memberId];
    this.ready.delete(memberId);
    this.publishMembers();
    this.broadcastState();
  }

  private send(clientId: string, message: Parameters<typeof serialize>[0]): void {
    sendToGuest(clientId, serialize(message));
  }

  private broadcastState(): void {
    if (this.snapshot.phase !== 'live') return;
    broadcastToGuests(serialize({ t: 'state', state: this.buildState() }));
  }

  private buildState(): RoomState {
    return {
      code: this.snapshot.code,
      name: this.snapshot.roomName,
      hostName: this.snapshot.hostName,
      revision: this.snapshot.revision,
      members: this.snapshot.members,
      queue: this.snapshot.queue,
      index: this.snapshot.index,
      anchor: this.snapshot.anchor ?? { positionSec: 0, hostTimeMs: now(), playing: false },
      track: this.snapshot.track,
    };
  }

  private publishMembers(): void {
    const members = [...this.members.values()].map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role,
      joinedAtMs: member.joinedAtMs,
      link: member.link,
      phase: member.phase,
    }));
    const stats = roomServerStats();
    this.patch({
      members,
      readings: { ...this.readings },
      served: stats
        ? {
          requests: stats.requests,
          bytes: stats.bytesServed,
          lastStatus: stats.lastStatus,
          notFound: stats.notFound,
        }
        : null,
    });
  }

  private sweep(): void {
    const nowMs = now();
    let changed = false;
    const gone: string[] = [];

    for (const member of this.members.values()) {
      if (member.phase !== 'stalled' && nowMs - member.lastSeenMs > MEMBER_SILENCE_MS) {
        member.phase = 'stalled';
        changed = true;
      }
      // A phone that reconnected has a new member; the old one goes.
      if (member.phase === 'stalled' && nowMs - member.lastSeenMs > 60_000) {
        gone.push(member.id);
      }
    }

    if (changed) this.publishMembers();
    for (const id of gone) this.removeMember(id);
  }

  private patch(next: Partial<HostSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
    this.updates.emit(this.snapshot);
  }
}

export function toRoomTrack(track: Track): RoomTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist?.name ?? '',
    album: track.album ?? '',
    art: track.albumImageUrl ?? '',
    durationSec: track.duration ?? 0,
    provider: track.provider,
    sourceId: track.sourceId,
  };
}
