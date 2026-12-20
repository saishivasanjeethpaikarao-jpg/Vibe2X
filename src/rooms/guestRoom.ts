import * as Network from 'expo-network';

import { Emitter } from './emitter';
import { PROBE_BURST, PROBE_BURST_GAP_MS, PROBE_INTERVAL_MS, STATUS_INTERVAL_MS } from './constants';
import { RoomClock, exchangeOffset } from './clock';
import { CLICK_ASSET } from './clickTrack';
import { parseHostMessage, serialize } from './protocol';
import { GuestSyncEngine } from './syncEngine';
import { Anchor, GuestReading, RoomLink, RoomMember, RoomState, RoomTrack, ServedTrack } from './types';
import { RoomInvite } from './invite';

/**
 * A guest: a socket to the host, a clock measured against it, and a player
 * that follows the room's timeline.
 *
 * Nothing here reads the app's player. The room's audio is its own, which is
 * what lets it seek and trim without touching the queue.
 */
export type GuestPhase = 'idle' | 'connecting' | 'joining' | 'live' | 'reconnecting' | 'ended' | 'error';

export type GuestSnapshot = {
  phase: GuestPhase;
  error: string | null;
  code: string;
  roomName: string;
  hostName: string;
  /** Where this guest is fetching audio from. */
  hostAddress: string;
  memberId: string;
  members: RoomMember[];
  queue: RoomTrack[];
  index: number;
  track: ServedTrack | null;
  anchor: Anchor | null;
  revision: number;
  reading: GuestReading | null;
  /** The host stopped answering: the room is over, the buffer is not. */
  hostLost: boolean;
};

export const EMPTY_GUEST_SNAPSHOT: GuestSnapshot = {
  phase: 'idle',
  error: null,
  code: '',
  roomName: '',
  hostName: '',
  hostAddress: '',
  memberId: '',
  members: [],
  queue: [],
  index: -1,
  track: null,
  anchor: null,
  revision: -1,
  reading: null,
  hostLost: false,
};

const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 15000];

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export class GuestRoom {
  readonly updates = new Emitter<GuestSnapshot>();

  private snapshot: GuestSnapshot = { ...EMPTY_GUEST_SNAPSHOT };
  private invite: RoomInvite | null = null;
  private socket: WebSocket | null = null;
  private clock = new RoomClock();
  private engine: GuestSyncEngine;
  private probeId = 0;
  private probeTimer: ReturnType<typeof setInterval> | null = null;
  private burstTimer: ReturnType<typeof setTimeout> | null = null;
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private closing = false;
  private displayName = 'Guest';
  private link: RoomLink = 'unknown';
  private pauseMainPlayer: () => void = () => undefined;
  private loadedTrackId: string | null = null;

  constructor() {
    this.engine = new GuestSyncEngine(this.clock);
  }

  get state(): GuestSnapshot {
    return this.snapshot;
  }

  async connect(
    invite: RoomInvite,
    options: { name: string; pauseMainPlayer?: () => void }
  ): Promise<void> {
    this.closing = false;
    this.invite = invite;
    this.displayName = (options.name || 'Guest').slice(0, 40);
    this.pauseMainPlayer = options.pauseMainPlayer ?? (() => undefined);
    this.reconnectAttempt = 0;
    this.link = await this.readLink();
    this.patch({
      ...EMPTY_GUEST_SNAPSHOT,
      phase: 'connecting',
      code: invite.code,
      roomName: invite.name,
      hostAddress: `${invite.host}:${invite.port}`,
    });
    this.open();
  }

  disconnect(): void {
    this.closing = true;
    this.teardown();
    this.patch({ ...EMPTY_GUEST_SNAPSHOT });
  }

  /** Speaker/Bluetooth compensation, in ms. Positive means "play ahead". */
  setTrim(ms: number): void {
    this.engine.setTrim(ms);
    this.publishReading();
  }

  /** Load the current song again, after the player or the network failed. */
  async retryAudio(): Promise<void> {
    const track = this.snapshot.track;
    const anchor = this.snapshot.anchor;
    if (!track || !anchor) return;
    this.loadedTrackId = null;
    this.patch({ error: null });
    await this.loadTrack(track, anchor);
  }

  /** Leave the room but keep the current song playing on this phone. */
  continueLocally(): void {
    this.closing = true;
    this.teardown();
    this.patch({ ...EMPTY_GUEST_SNAPSHOT });
  }

  // ---- internals -----------------------------------------------------------

  private async readLink(): Promise<RoomLink> {
    try {
      const state = await Network.getNetworkStateAsync();
      if (state.type === Network.NetworkStateType.WIFI) return 'wifi';
      if (state.type === Network.NetworkStateType.CELLULAR) return 'cellular';
      return 'unknown';
    } catch {
      return 'unknown';
    }
  }

  private open(): void {
    const invite = this.invite;
    if (!invite) return;

    let socket: WebSocket;
    try {
      socket = new WebSocket(`ws://${invite.host}:${invite.port}/ws`);
    } catch (e) {
      this.patch({ phase: 'error', error: e instanceof Error ? e.message : 'Could not open a socket.' });
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.reconnectAttempt = 0;
      this.patch({ phase: 'joining', error: null });
      this.send({
        t: 'hello',
        v: 1,
        token: invite.token,
        name: this.displayName,
        link: this.link,
      });
    };

    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      this.handle(event.data);
    };

    socket.onerror = () => {
      // onclose always follows; nothing to say twice.
    };

    socket.onclose = () => {
      this.socket = null;
      this.stopTimers();
      if (this.closing) return;
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.closing) return;
    const delay = RECONNECT_DELAYS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS.length - 1)];
    this.reconnectAttempt += 1;

    if (this.reconnectAttempt > RECONNECT_DELAYS.length + 2) {
      // The host is gone. The current song plays out from this phone's buffer.
      this.patch({
        phase: 'ended',
        hostLost: true,
        error: 'The host stopped answering. The room ended.',
      });
      return;
    }

    this.patch({ phase: 'reconnecting', error: null });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
  }

  private handle(raw: string): void {
    const message = parseHostMessage(raw);
    if (!message) return;

    switch (message.t) {
      case 'welcome': {
        this.patch({ memberId: message.memberId, phase: 'live', error: null });
        this.applyState(message.state);
        this.startProbeBurst();
        this.startStatusLoop();
        return;
      }

      case 'probeReply': {
        const { offsetMs, rttMs } = exchangeOffset(message.t0, message.t1, message.t2, now());
        if (this.clock.accepts(rttMs)) this.clock.add(offsetMs, rttMs);
        return;
      }

      case 'state': {
        this.applyState(message.state);
        return;
      }

      case 'rejected': {
        this.closing = true;
        this.teardown();
        this.patch({ phase: 'error', error: message.reason });
        return;
      }
    }
  }

  private applyState(state: RoomState): void {
    if (state.revision < this.snapshot.revision) return;

    const previous = this.snapshot.track;
    const changedTrack = !previous || previous.id !== state.track?.id;

    this.patch({
      revision: state.revision,
      roomName: state.name,
      hostName: state.hostName,
      members: state.members,
      queue: state.queue,
      index: state.index,
      track: state.track,
      anchor: state.anchor,
    });

    if (!state.track) return;

    if (changedTrack || this.loadedTrackId !== state.track.id) {
      this.loadedTrackId = state.track.id;
      void this.loadTrack(state.track, state.anchor);
      return;
    }

    this.engine.applyAnchor(state.anchor);
    this.publishReading();
  }

  private async loadTrack(track: ServedTrack, anchor: Anchor): Promise<void> {
    this.pauseMainPlayer();

    if (track.id === 'click') {
      await this.engine.playClickTrack(anchor, CLICK_ASSET);
      this.send({ t: 'ready', rev: this.snapshot.revision });
      this.publishReading();
      return;
    }

    const invite = this.invite;
    if (!invite) return;

    // Ask the host for two bytes before handing the URL to the player. This is
    // the difference between "the network never reached the host" and "the host
    // answered and the player still would not play", which are different bugs.
    const candidates = invite.hosts?.length ? invite.hosts : [invite.host];
    let url = `http://${candidates[0]}:${invite.port}${track.path}`;
    let problem: string | null = null;

    for (const candidate of candidates) {
      const attempt = `http://${candidate}:${invite.port}${track.path}`;
      problem = await this.probeStream(attempt);
      if (!problem) {
        url = attempt;
        this.patch({ hostAddress: `${candidate}:${invite.port}` });
        break;
      }
    }

    if (problem) this.patch({ error: problem });

    try {
      await this.engine.load(url);
      this.engine.applyAnchor(anchor);
      // Tell the host this device has the track, so a track change does not
      // wait on a phone that is already there.
      this.send({ t: 'ready', rev: this.snapshot.revision });
    } catch (e) {
      this.patch({ error: e instanceof Error ? e.message : 'That song would not load.' });
    }
    this.publishReading();
  }

  /** Returns a sentence when the host could not be reached, null when it answered. */
  private async probeStream(url: string): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const address = url.replace(/^http:\/\//, '').split('/')[0];
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-1' },
        signal: controller.signal,
      });
      if (response.status !== 200 && response.status !== 206) {
        return `The host answered ${response.status} for this song, so it has no audio to serve.`;
      }
      return null;
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      return `This phone could not reach the host at ${address}. Check that both phones are on the same Wi-Fi, or on the host's hotspot. (${reason})`;
    } finally {
      clearTimeout(timer);
    }
  }

  private startProbeBurst(): void {
    this.stopProbeTimers();
    let sent = 0;

    const burst = () => {
      if (!this.socket || sent >= PROBE_BURST) {
        this.burstTimer = null;
        this.startProbeLoop();
        return;
      }
      sent += 1;
      this.probe();
      this.burstTimer = setTimeout(burst, PROBE_BURST_GAP_MS);
    };

    burst();
  }

  private startProbeLoop(): void {
    if (this.probeTimer) return;
    this.probeTimer = setInterval(() => {
      this.probe();
      // A path that changed is a clock that has to be measured again.
      if (this.clock.sampleCount > 0 && !this.clock.ready) this.startProbeBurst();
    }, PROBE_INTERVAL_MS);
  }

  private probe(): void {
    this.probeId += 1;
    this.send({ t: 'probe', id: this.probeId, t0: now() });
  }

  private startStatusLoop(): void {
    if (this.statusTimer) return;
    this.statusTimer = setInterval(() => {
      const reading = this.engine.reading(this.link);
      this.send({
        t: 'status',
        rev: this.snapshot.revision,
        status: {
          measuredOffsetMs: reading.measuredOffsetMs,
          clockUncertaintyMs: reading.clockUncertaintyMs,
          trimMs: reading.trimMs,
          stalls: reading.stalls,
          positionSec: reading.positionSec,
          playing: reading.playing,
          buffering: reading.buffering,
          link: reading.link,
          audioError: reading.audioError,
        },
      });
      this.patch({ reading });
    }, STATUS_INTERVAL_MS);
  }

  private publishReading(): void {
    this.patch({ reading: this.engine.reading(this.link) });
  }

  private send(message: Parameters<typeof serialize>[0]): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return;
    try {
      socket.send(serialize(message));
    } catch {
      // A socket that died between the check and the send reconnects.
    }
  }

  private stopProbeTimers(): void {
    if (this.burstTimer) {
      clearTimeout(this.burstTimer);
      this.burstTimer = null;
    }
  }

  private stopTimers(): void {
    this.stopProbeTimers();
    if (this.probeTimer) {
      clearInterval(this.probeTimer);
      this.probeTimer = null;
    }
    if (this.statusTimer) {
      clearInterval(this.statusTimer);
      this.statusTimer = null;
    }
  }

  private teardown(): void {
    this.stopTimers();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.socket?.close();
    } catch {
      // already closed
    }
    this.socket = null;
    this.engine.stop();
    this.clock.reset();
    this.loadedTrackId = null;
  }

  private patch(next: Partial<GuestSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
    this.updates.emit(this.snapshot);
  }
}
