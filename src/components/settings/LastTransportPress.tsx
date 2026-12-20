import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { readTransportPress, TransportPress } from '../../playback/diagnostics';
import { FONTS, SIZES, THEME } from '../../constants/theme';

/**
 * The last play/pause press, in the words that settle a disagreement.
 *
 * When a pause press leaves the music playing, this line says whether the app
 * thought it was paused, whether the player was actually playing, and whether
 * a load was in flight when he pressed.
 */
export function LastTransportPress() {
  const [press, setPress] = useState<TransportPress | null>(null);
  const [checked, setChecked] = useState(false);

  const load = useCallback(() => {
    void readTransportPress().then((next) => {
      setPress(next);
      setChecked(true);
    });
  }, []);

  useEffect(load, [load]);

  const meaning = press
    ? press.decided === 'pause'
      ? 'Paused the player'
      : press.decided === 'play'
        ? 'Started the player'
        : press.decided === 'load'
          ? 'Loaded the track and started it'
          : 'Press ignored during a load'
    : '';

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Last play or pause press</Text>
        <TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel="Refresh last transport press">
          <Text style={styles.refresh}>Refresh</Text>
        </TouchableOpacity>
      </View>
      {press ? (
        <>
          <Text style={styles.value}>{meaning}</Text>
          <Text style={styles.detail}>
            App showed {press.uiPlaying ? 'playing' : 'paused'} · player was {press.enginePlaying ? 'playing' : 'paused'}
            {press.transitioning ? ' · a load was in flight' : ''}
          </Text>
          <Text style={styles.detail}>{new Date(press.at).toLocaleString()}</Text>
        </>
      ) : (
        <Text style={styles.detail}>{checked ? 'Nothing recorded yet.' : 'Checking…'}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: THEME.background.elevated, borderRadius: SIZES.radius.md, padding: SIZES.md, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  refresh: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
  value: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.primary },
  detail: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: THEME.text.secondary },
});
