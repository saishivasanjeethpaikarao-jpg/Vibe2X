import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { COLORS, SIZES, THEME } from '../../constants/theme';

/**
 * Start a room.
 *
 * Two things are on this screen because they are the two things that decide
 * whether the room works: the name, and whether everyone is on the same Wi-Fi
 * or on this phone's hotspot.
 */
export function CreateRoomPanel(props: {
  playingTitle: string | null;
  onCancel: () => void;
  onCreate: (roomName: string) => void;
  onJoinInstead: () => void;
}) {
  const [name, setName] = useState('Living room');
  const [busy, setBusy] = useState(false);

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text style={styles.eyebrow}>VIBE2X ROOMS</Text>
        <Text style={styles.title}>Play one song on every phone</Text>
        <Text style={styles.body}>
          This phone becomes the room. It serves the audio, keeps the clock, and owns the queue.
          Nobody needs internet except this phone, and even that only until the song is downloaded.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Room name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          style={styles.input}
          maxLength={40}
          placeholder="Living room"
          placeholderTextColor={COLORS.text.muted}
          accessibilityLabel="Room name"
        />
        <Text style={styles.hint}>
          {props.playingTitle
            ? `Starting from "${props.playingTitle}".`
            : 'Start something playing first, then open the room: the room follows this phone.'}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Before you start</Text>
        <Text style={styles.body}>
          Everyone joins the same Wi-Fi, or this phone turns on its hotspot and everyone joins that.
          On a hotspot, guests need no mobile data at all.
        </Text>
        <Text style={[styles.body, styles.bodySpaced]}>
          If your Wi-Fi blocks phones talking to each other, guests cannot connect. The hotspot has no
          such problem, because this phone is the access point.
        </Text>
      </View>

      <TouchableOpacity
        style={[styles.primary, busy && styles.primaryBusy]}
        disabled={busy}
        onPress={() => {
          setBusy(true);
          props.onCreate(name.trim() || 'Room');
        }}
        accessibilityRole="button"
        accessibilityLabel="Start the room"
      >
        <Text style={styles.primaryText}>{busy ? 'Opening the room…' : 'Start the room'}</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.secondary} onPress={props.onJoinInstead} accessibilityRole="button" accessibilityLabel="Join a room instead">
        <Text style={styles.secondaryText}>Join a room instead</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.ghost} onPress={props.onCancel} accessibilityRole="button" accessibilityLabel="Close">
        <Text style={styles.ghostText}>Not now</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

export const roomPanelStyles = StyleSheet.create({
  container: {
    padding: SIZES.lg,
    paddingBottom: SIZES.xxxl,
    gap: SIZES.md,
  },
  header: { gap: SIZES.sm, paddingTop: SIZES.md },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 1.6,
    fontWeight: '700',
    color: COLORS.text.secondary,
  },
  title: { fontSize: 26, fontWeight: '700', color: COLORS.text.primary, lineHeight: 32 },
  body: { fontSize: 14, lineHeight: 21, color: COLORS.text.secondary },
  bodySpaced: { marginTop: SIZES.sm },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.glassBorder,
    padding: SIZES.md,
    gap: SIZES.sm,
  },
  label: {
    fontSize: 11,
    letterSpacing: 1.2,
    fontWeight: '700',
    color: COLORS.text.secondary,
    textTransform: 'uppercase',
  },
  input: {
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: SIZES.md,
    backgroundColor: COLORS.surfaceRaised,
    color: COLORS.text.primary,
    fontSize: 16,
  },
  hint: { fontSize: 12, lineHeight: 17, color: COLORS.text.muted },
  primary: {
    minHeight: 52,
    borderRadius: 16,
    backgroundColor: THEME.accent.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBusy: { opacity: 0.6 },
  primaryText: { color: THEME.text.inverse, fontSize: 16, fontWeight: '700' },
  secondary: {
    minHeight: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceRaised,
  },
  secondaryText: { color: COLORS.text.primary, fontSize: 15, fontWeight: '600' },
  ghost: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  ghostText: { color: COLORS.text.secondary, fontSize: 14 },
});

const styles = roomPanelStyles;
