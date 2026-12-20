import { AudioPlayer, createAudioPlayer } from 'expo-audio';

import { RoomClock } from './clock';
import { EVALUATION_INTERVAL_MS, STARTUP_LEAD_MS } from './constants';
import { Anchor, GuestReading, RoomLink } from './types';
import { decideCorrection, planStart, positionAt } from './timeline';

/**
 * A guest's playback.
 *
 * This is deliberately its own player and not the app's PlaybackEngine: a room
 * needs to seek, trim the rate and read its own position, and none of that
 * belongs in the queue-driven player the rest of the app depends on. The
 * screen pauses the main player before a room starts.
 *
 * Everything this class reports is measured on this device: its position comes
 * from its own player, and the expected position comes from the host's clock
 * through the offset the guest measured itself.
 */
export class GuestSyncEngine {
  private player: AudioPlayer | null = null;
  private subscription: { remove: () => void } | null = null;
  private anchor: Anchor | null = null;
  private url: string | null = null;

  private rate = 1;
  private trimMs = 0;
  private lastSeekAtMs = Number.NEGATIVE_INFINITY;
  private buffering = false;
  private stalls = 0;
  private positionSec = 0;
  private playing = false;
  private loaded = false;
  /** The player's own last error, if it has one. Silence has a reason. */
  private lastError: string | null = null;
  /** True once the player has ever reported a position past the start. */
  private started = false;

  private timer: ReturnType<typeof setInterval> | null = null;
  private pendingStart: ReturnType<typeof setTimeout> | null = null;
  private startupLeadMs = STARTUP_LEAD_MS;

  constructor(private readonly clock: RoomClock) {}

  get isLoaded(): boolean {
    return this.loaded;
  }

  get currentUrl(): string | null {
    return this.url;
  }

  /** Point the engine at the host's copy of a track. */
  async load(url: string): Promise<void> {
    if (this.url === url && this.player) return;
    this.disposePlayer();

    const player = createAudioPlayer(
      { uri: url },
      // A deep forward buffer: the source is a phone on the same network, so
      // reading ahead is cheap and a stall is what costs sync.
      { updateInterval: 250, preferredForwardBufferDuration: 30 }
    );

    this.subscription = player.addListener('playbackStatusUpdate', (status) => {
      const wasBuffering = this.buffering;
      this.buffering = Boolean(status?.isBuffering);
      this.playing = Boolean(status?.playing);
      this.loaded = Boolean(status?.isLoaded);
      if (typeof status?.currentTime === 'number') {
        this.positionSec = status.currentTime;
        if (status.currentTime > 0.05) this.started = true;
      }
      if (status?.error) this.lastError = String(status.error);
      if (this.buffering && !wasBuffering) this.stalls += 1;
    });

    this.player = player;
    this.url = url;
    this.loaded = false;
    this.stalls = 0;
    this.rate = 1;
    this.started = false;
    this.lastError = null;
    this.lastSeekAtMs = Number.NEGATIVE_INFINITY;

    this.ensureLoop();
  }

  /**
   * Apply the room's anchor. A scheduled start waits and pre-rolls; a running
   * track is joined where the room is, never at the beginning.
   */
  applyAnchor(anchor: Anchor): void {
    this.anchor = anchor;
    if (!this.player) return;

    // The loop is what makes a late start recoverable, so it starts here as
    // well as in load(). A click track replaces the player without loading one.
    this.ensureLoop();
    this.cancelPendingStart();

    const hostNowMs = this.clock.localToHost(now());
    const plan = planStart({ anchor, hostNowMs, startupLeadMs: this.startupLeadMs });

    if (!anchor.playing) {
      // Paused room: sit at the anchor's position, silently.
      void this.seekQuietly(anchor.positionSec + this.trimMs / 1000);
      this.player.pause();
      return;
    }

    if (plan.immediate) {
      void this.startAt(anchor);
      return;
    }

    this.pendingStart = setTimeout(() => {
      this.pendingStart = null;
      void this.startAt(anchor);
    }, Math.max(0, plan.waitMs));
  }

  /** Speaker/Bluetooth compensation: play this many ms ahead of the room. */
  setTrim(ms: number): void {
    const next = Math.max(-2000, Math.min(2000, Math.round(ms)));
    if (next === this.trimMs) return;
    this.trimMs = next;
    if (this.anchor && this.anchor.playing) {
      const expected = positionAt(this.anchor, this.clock.localToHost(now()));
      void this.hardSeek(expected + this.trimMs / 1000);
    }
  }

  getTrim(): number {
    return this.trimMs;
  }

  /** The click track: a local asset, on the same timeline as a song. */
  async playClickTrack(anchor: Anchor, asset: number): Promise<void> {
    this.disposePlayer();
    const player = createAudioPlayer(asset, { updateInterval: 250 });
    this.subscription = player.addListener('playbackStatusUpdate', (status) => {
      this.playing = Boolean(status?.playing);
      this.buffering = Boolean(status?.isBuffering);
      this.loaded = Boolean(status?.isLoaded);
      if (typeof status?.currentTime === 'number') this.positionSec = status.currentTime;
    });
    this.player = player;
    this.url = 'click';
    this.loaded = false;
    this.stalls = 0;
    this.started = false;
    this.lastError = null;
    this.rate = 1;
    this.lastSeekAtMs = Number.NEGATIVE_INFINITY;
    this.ensureLoop();
    this.applyAnchor(anchor);
  }

  reading(link: RoomLink): GuestReading {
    const expected = this.anchor ? positionAt(this.anchor, this.clock.localToHost(now())) : 0;
    const actual = this.player ? Number(this.player.currentTime ?? 0) || 0 : 0;
    const measuredOffsetMs = this.anchor ? (actual - expected) * 1000 : 0;

    return {
      measuredOffsetMs,
      clockUncertaintyMs: this.clock.uncertaintyMs,
      trimMs: this.trimMs,
      stalls: this.stalls,
      positionSec: actual,
      playing: this.playing,
      buffering: this.buffering,
      link,
      audioError: this.lastError,
      started: this.started,
      streamUrl: this.url && this.url !== 'click' ? this.url : null,
      clockOffsetMs: this.clock.offsetMs,
      rate: this.rate,
    };
  }

  stop(): void {
    this.cancelPendingStart();
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.disposePlayer();
    this.anchor = null;
  }

  // ---- internals -----------------------------------------------------------

  /**
   * Start at wherever the room is *now*.
   *
   * The target is recomputed on every attempt rather than captured once: a
   * player that refuses the first seek (the source is not ready yet) would
   * otherwise retry to a position the room has already left behind, and land
   * a few hundred milliseconds late with nothing to show for it.
   */
  private async startAt(anchor: Anchor, attempt = 0): Promise<void> {
    const player = this.player;
    if (!player) return;

    const plan = planStart({
      anchor,
      hostNowMs: this.clock.localToHost(now()),
      startupLeadMs: this.startupLeadMs,
    });

    try {
      await player.seekTo(Math.max(0, plan.seekToSec + this.trimMs / 1000));
      this.lastSeekAtMs = now();
      player.setPlaybackRate(1);
      this.rate = 1;
      player.play();
    } catch {
      // A seek before the source is ready is not a failure: wait for the load
      // and try again, but only for a few seconds.
      if (attempt < 12 && this.player === player) {
        this.pendingStart = setTimeout(() => {
          this.pendingStart = null;
          void this.startAt(anchor, attempt + 1);
        }, 250);
      }
    }
  }

  private async seekQuietly(positionSec: number): Promise<void> {
    try {
      await this.player?.seekTo(Math.max(0, positionSec));
      this.lastSeekAtMs = now();
    } catch {
      // best effort
    }
  }

  private async hardSeek(positionSec: number): Promise<void> {
    const player = this.player;
    if (!player) return;
    try {
      await player.seekTo(Math.max(0, positionSec));
      this.lastSeekAtMs = now();
      if (this.rate !== 1) {
        player.setPlaybackRate(1);
        this.rate = 1;
      }
    } catch {
      // best effort
    }
  }

  /**
   * The correction loop. It runs on a timer rather than on a render, and every
   * decision comes from the measured position, never from what the room hopes.
   */
  private evaluate(): void {
    const player = this.player;
    const anchor = this.anchor;
    if (!player || !anchor || !anchor.playing) return;
    // Before the first load there is no honest position to measure.
    if (!this.loaded) return;

    const localNow = now();
    const expected = positionAt(anchor, this.clock.localToHost(localNow));
    const actual = Number(player.currentTime ?? 0) || 0;

    // The trim is a deliberate offset, so it is removed before judging.
    const measured = (actual - expected) * 1000 - this.trimMs;

    const action = decideCorrection({
      measuredOffsetMs: measured,
      expectedPositionSec: expected,
      sinceSeekMs: localNow - this.lastSeekAtMs,
      buffering: this.buffering,
      trimming: this.rate !== 1,
      startupLeadMs: this.startupLeadMs,
    });

    if (action.kind === 'trim') {
      if (this.rate !== action.rate) {
        try {
          player.setPlaybackRate(action.rate);
          this.rate = action.rate;
        } catch {
          // A rate the platform refuses leaves the room no worse than before.
        }
      }
      return;
    }

    if (action.kind === 'seek') {
      void this.hardSeek(action.toSec + this.trimMs / 1000);
      return;
    }

    // A trim that has finished still has to be handed back.
    if (this.rate !== 1 && Math.abs(measured) <= 10) {
      try {
        player.setPlaybackRate(1);
        this.rate = 1;
      } catch {
        // best effort
      }
    }
  }

  private ensureLoop(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.evaluate(), EVALUATION_INTERVAL_MS);
  }

  private cancelPendingStart(): void {
    if (this.pendingStart) {
      clearTimeout(this.pendingStart);
      this.pendingStart = null;
    }
  }

  private disposePlayer(): void {
    this.subscription?.remove();
    this.subscription = null;
    try {
      this.player?.pause();
      this.player?.remove();
    } catch {
      // A player that is already gone is fine.
    }
    this.player = null;
    this.url = null;
    this.loaded = false;
    this.playing = false;
    this.buffering = false;
    this.started = false;
    this.lastError = null;
  }
}

/** Monotonic, so a system clock change cannot move the room. */
function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}
