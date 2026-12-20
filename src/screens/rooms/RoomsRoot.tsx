import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS } from '../../constants/theme';
import { usePlayer, useProgress } from '../../hooks/usePlayer';
import { CLICK_ASSET } from '../../rooms/clickTrack';
import { RoomClock } from '../../rooms/clock';
import { GuestSnapshot } from '../../rooms/guestRoom';
import { HostSnapshot } from '../../rooms/hostRoom';
import { parseInvite, RoomInvite } from '../../rooms/invite';
import { GuestSyncEngine } from '../../rooms/syncEngine';
import { guestRoom, hostRoom } from '../../rooms/runtime';
import { CreateRoomPanel } from './CreateRoomPanel';
import { JoinRoomPanel } from './JoinRoomPanel';
import { LiveRoomPanel } from './LiveRoomPanel';

/**
 * Where rooms live in the app.
 *
 * Mounted once, renders nothing until it is opened, and owns the two things
 * that need a component: the deep link a shared invite arrives on, and the
 * mirror that keeps the room following the host's own player.
 */
export type RoomsPanel = 'closed' | 'home' | 'join' | 'live';

let openFromAnywhere: (() => void) | null = null;

/** Open the rooms sheet. The entry point in Now Playing calls this. */
export function openRooms(): void {
  openFromAnywhere?.();
}

export function RoomsRoot() {
  const insets = useSafeAreaInsets();
  const player = usePlayer();
  const progress = useProgress();

  const [panel, setPanel] = useState<RoomsPanel>('closed');
  const [hidden, setHidden] = useState(true);
  const [host, setHost] = useState<HostSnapshot>(hostRoom.state);
  const [guest, setGuest] = useState<GuestSnapshot>(guestRoom.state);
  const [invite, setInvite] = useState<RoomInvite | null>(null);
  const [prefillCode, setPrefillCode] = useState('');

  const playerRef = useRef(player);
  const progressRef = useRef(progress);
  playerRef.current = player;
  progressRef.current = progress;

  // The host's own click track, played through the same engine guests use.
  const clickEngineRef = useRef<GuestSyncEngine | null>(null);
  if (!clickEngineRef.current) {
    const clock = new RoomClock();
    // This phone's monotonic clock is the room clock, so its offset is zero.
    clock.add(0, 0);
    clickEngineRef.current = new GuestSyncEngine(clock);
  }

  useEffect(() => hostRoom.updates.subscribe(setHost), []);
  useEffect(() => guestRoom.updates.subscribe(setGuest), []);

  useEffect(() => {
    openFromAnywhere = () => setHidden(false);
    return () => {
      openFromAnywhere = null;
    };
  }, []);

  // A shared invite arrives as a deep link and opens the join panel with it.
  useEffect(() => {
    const handle = (url: string | null) => {
      const parsed = parseInvite(url);
      if (!parsed) return;
      setInvite(parsed);
      setPanel('join');
      setHidden(false);
    };
    void Linking.getInitialURL().then(handle).catch(() => undefined);
    const subscription = Linking.addEventListener('url', (event) => handle(event.url));
    return () => subscription.remove();
  }, []);

  // The room follows the host's player. mirror() is idempotent: it decides
  // whether anything actually changed, so polling it is harmless.
  useEffect(() => {
    const timer = setInterval(() => {
      if (hostRoom.state.phase !== 'live') return;
      const current = playerRef.current;
      const track = current.currentTrack;
      const index = track ? current.queue.findIndex((entry) => entry.id === track.id) : -1;
      void hostRoom.mirror({
        track,
        queue: current.queue,
        index: Math.max(-1, index),
        positionSec: progressRef.current.position,
        playing: current.isPlaying,
      });
    }, 1500);
    return () => clearInterval(timer);
  }, []);

  const role: 'host' | 'guest' | 'none' = host.phase === 'live' || host.phase === 'starting'
    ? 'host'
    : guest.phase !== 'idle'
      ? 'guest'
      : 'none';

  const close = useCallback(() => setHidden(true), []);

  const pauseMainPlayer = useCallback(() => {
    const current = playerRef.current;
    if (current.isPlaying) current.togglePlayPause();
  }, []);

  const startHost = useCallback(async (roomName: string) => {
    const current = playerRef.current;
    await hostRoom.start({
      hostName: 'This phone',
      roomName,
      queue: current.queue,
      index: Math.max(-1, current.queue.findIndex((entry) => entry.id === current.currentTrack?.id)),
    });
    setPanel('live');
    setHidden(false);
  }, []);

  const joinRoom = useCallback(async (target: RoomInvite, name: string) => {
    await guestRoom.connect(target, { name, pauseMainPlayer });
    setPanel('live');
    setHidden(false);
  }, [pauseMainPlayer]);

  const leave = useCallback(async () => {
    if (hostRoom.state.phase !== 'idle') await hostRoom.stop();
    if (guestRoom.state.phase !== 'idle') guestRoom.disconnect();
    clickEngineRef.current?.stop();
    setPanel('closed');
    setHidden(true);
  }, []);

  const runClickTest = useCallback(async () => {
    const current = playerRef.current;
    if (current.isPlaying) current.togglePlayPause();
    await hostRoom.announceClick();
    const anchor = hostRoom.state.anchor;
    if (anchor) await clickEngineRef.current?.playClickTrack(anchor, CLICK_ASSET);
  }, []);

  const visible = !hidden;

  // Progress ticks four times a second; the room panels do not need to follow
  // that, so the element is rebuilt only when the room itself changes.
  const content = useMemo(() => (
        role === 'host' ? (
          <LiveRoomPanel
            role="host"
            host={host}
            topInset={insets.top}
            onClose={close}
            onLeave={leave}
            onSyncTest={runClickTest}
          />
        ) : role === 'guest' ? (
          <LiveRoomPanel
            role="guest"
            guest={guest}
            topInset={insets.top}
            onClose={close}
            onLeave={leave}
            onContinueLocally={() => {
              guestRoom.continueLocally();
              setPanel('closed');
              setHidden(true);
            }}
          />
        ) : panel === 'join' ? (
          <JoinRoomPanel
            initialInvite={invite}
            initialCode={prefillCode}
            onCancel={close}
            onJoin={joinRoom}
          />
        ) : (
          <CreateRoomPanel
            playingTitle={player.currentTrack?.title ?? null}
            onCancel={close}
            onCreate={startHost}
            onJoinInstead={() => {
              setPrefillCode('');
              setInvite(null);
              setPanel('join');
            }}
          />
        )
  ), [role, host, guest, panel, invite, prefillCode, player.currentTrack?.title, close, leave, joinRoom, startHost, runClickTest, insets.top]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <View style={styles.root}>{content}</View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
});
