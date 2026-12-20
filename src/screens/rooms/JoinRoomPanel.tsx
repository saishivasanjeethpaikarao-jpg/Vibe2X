import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { COLORS, SIZES } from '../../constants/theme';
import { isPrivateIPv4, RoomInvite } from '../../rooms/invite';
import { normalizeRoomCode } from '../../rooms/roomCode';
import { lookupRoom } from '../../../modules/room-net';
import { roomPanelStyles as shared } from './CreateRoomPanel';
import { ScanQrSheet } from './ScanQrSheet';

/**
 * Join a room.
 *
 * The invite carries everything, so this screen has three levels, each more
 * manual than the last: the link you tapped, the four-character code (which
 * asks the network who is hosting it), and the host's address typed by hand
 * when the network refuses to answer.
 */
export function JoinRoomPanel(props: {
  initialInvite: RoomInvite | null;
  initialCode: string;
  onCancel: () => void;
  onJoin: (invite: RoomInvite, name: string) => void;
}) {
  const [invite, setInvite] = useState<RoomInvite | null>(props.initialInvite);
  const [code, setCode] = useState(props.initialCode);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('47777');
  const [name, setName] = useState('Guest');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  const find = async () => {
    const normalized = normalizeRoomCode(code);
    if (!normalized) {
      setStatus('A room code is four characters, like K7M4.');
      return;
    }
    setBusy(true);
    setStatus('Asking this network who is hosting that room…');
    const result = await lookupRoom(normalized);
    setBusy(false);

    if (result.found && result.host && result.port && result.token) {
      setInvite({
        code: normalized,
        host: result.host,
        port: result.port,
        token: result.token,
        name: result.name || 'Room',
      });
      setStatus(null);
      return;
    }
    setStatus(
      'No room answered. Check that this phone is on the same Wi-Fi or hotspot as the host, then try the address below.'
    );
  };

  const joinManually = () => {
    const normalized = normalizeRoomCode(code);
    const portNumber = Number(port);
    if (!normalized) {
      setStatus('A room code is four characters, like K7M4.');
      return;
    }
    if (!isPrivateIPv4(host.trim())) {
      setStatus('That does not look like a local address. It should look like 192.168.43.1.');
      return;
    }
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      setStatus('That port is not a number a server could listen on.');
      return;
    }
    // The token cannot be guessed: without it the host refuses the join.
    setStatus('A typed address still needs the token from the host. Ask the host to share the invite.');
  };

  return (
    <ScrollView contentContainerStyle={shared.container} keyboardShouldPersistTaps="handled">
      <View style={shared.header}>
        <Text style={shared.eyebrow}>VIBE2X ROOMS</Text>
        <Text style={shared.title}>{invite ? 'Join this room' : 'Join a room'}</Text>
        <Text style={shared.body}>
          {invite
            ? `${invite.name}, hosted at ${invite.host}. Your phone will play the host's copy of the song.`
            : 'Tap the invite the host sent you, or type the four-character code from their screen.'}
        </Text>
      </View>

      {!invite && (
        <TouchableOpacity
          style={shared.primary}
          onPress={() => setScanning(true)}
          accessibilityRole="button"
          accessibilityLabel="Scan the room's QR code"
        >
          <Text style={shared.primaryText}>Scan the QR</Text>
        </TouchableOpacity>
      )}

      {!invite && (
        <View style={shared.card}>
          <Text style={shared.label}>Or type the code</Text>
          <TextInput
            value={code}
            onChangeText={(text) => setCode(text.toUpperCase())}
            style={[shared.input, styles.codeInput]}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={6}
            placeholder="K7M4"
            placeholderTextColor={COLORS.text.muted}
            accessibilityLabel="Room code"
          />
          <TouchableOpacity
            style={[shared.secondary, busy && styles.disabled]}
            disabled={busy}
            onPress={find}
            accessibilityRole="button"
            accessibilityLabel="Find the room on this network"
          >
            <Text style={shared.secondaryText}>{busy ? 'Looking…' : 'Find the room'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {!invite && (
        <View style={shared.card}>
          <Text style={shared.label}>Host address, if the code did not find it</Text>
          <TextInput
            value={host}
            onChangeText={setHost}
            style={shared.input}
            keyboardType="numbers-and-punctuation"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="192.168.43.1"
            placeholderTextColor={COLORS.text.muted}
            accessibilityLabel="Host address"
          />
          <TextInput
            value={port}
            onChangeText={setPort}
            style={shared.input}
            keyboardType="number-pad"
            placeholder="47777"
            placeholderTextColor={COLORS.text.muted}
            accessibilityLabel="Host port"
          />
          <TouchableOpacity style={shared.secondary} onPress={joinManually} accessibilityRole="button" accessibilityLabel="Use this address">
            <Text style={shared.secondaryText}>Use this address</Text>
          </TouchableOpacity>
        </View>
      )}

      {!!status && <Text style={styles.status}>{status}</Text>}

      {invite && (
        <>
          <View style={shared.card}>
            <Text style={shared.label}>Your name in the room</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              style={shared.input}
              maxLength={40}
              placeholder="Guest"
              placeholderTextColor={COLORS.text.muted}
              accessibilityLabel="Your name in the room"
            />
          </View>
          <TouchableOpacity
            style={shared.primary}
            onPress={() => props.onJoin(invite, name.trim() || 'Guest')}
            accessibilityRole="button"
            accessibilityLabel="Join the room"
          >
            <Text style={shared.primaryText}>Join</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={shared.ghost}
            onPress={() => {
              setInvite(null);
              setStatus(null);
            }}
            accessibilityRole="button"
            accessibilityLabel="Use a different room"
          >
            <Text style={shared.ghostText}>Use a different room</Text>
          </TouchableOpacity>
        </>
      )}

      <TouchableOpacity style={shared.ghost} onPress={props.onCancel} accessibilityRole="button" accessibilityLabel="Close">
        <Text style={shared.ghostText}>Close</Text>
      </TouchableOpacity>

      <ScanQrSheet
        visible={scanning}
        onClose={() => setScanning(false)}
        onUseCode={() => setScanning(false)}
        onScanned={(scanned) => {
          setInvite(scanned);
          setScanning(false);
          setStatus(null);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  codeInput: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 8,
    textAlign: 'center',
    minHeight: 60,
  },
  status: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.text.secondary,
    paddingHorizontal: SIZES.xs,
  },
  disabled: { opacity: 0.6 },
});
