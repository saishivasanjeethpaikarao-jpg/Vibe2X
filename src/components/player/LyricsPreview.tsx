import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Track } from '../../core/types';
import { useProgress } from '../../hooks/usePlayer';
import { Lyrics, LyricsService } from '../../services/LyricsService';
import { FONTS, SIZES, THEME } from '../../constants/theme';

/**
 * The current lines of the song, in the player, with a way into the full screen.
 *
 * It draws nothing when no lyrics provider returned anything for this track --
 * an empty card promising words that do not exist is worse than no card. It is
 * the only thing on the screen subscribed to position, so the words follow the
 * song without re-rendering the rest of the player.
 */
export function LyricsPreview({ track, onOpen }: { track: Track; onOpen: () => void }) {
  const { position } = useProgress();
  const [lyrics, setLyrics] = useState<Lyrics | null>(null);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setLyrics(null);
    void LyricsService.get(track, controller.signal)
      .then((result) => { if (live) setLyrics(result); })
      .catch(() => undefined);
    return () => { live = false; controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.id]);

  if (!lyrics || !lyrics.lines.some((line) => line.text.trim())) return null;

  const active = LyricsService.activeLineIndex(lyrics, position);
  const from = active >= 0 ? Math.max(0, active - 1) : 0;
  const lines = lyrics.lines.slice(from, from + 3).filter((line) => line.text.trim());

  return (
    <View style={styles.card} accessibilityLabel="Lyrics preview">
      <Text style={styles.label}>LYRICS PREVIEW</Text>
      <View style={styles.lines}>
        {lines.map((line, index) => (
          <Text
            key={`${from + index}`}
            style={[styles.line, active >= 0 && from + index === active && styles.activeLine]}
            numberOfLines={2}
          >
            {line.text}
          </Text>
        ))}
        <LinearGradient
          colors={['rgba(18,18,22,0)', 'rgba(18,18,22,0.96)']}
          style={styles.fade}
          pointerEvents="none"
        />
      </View>
      <TouchableOpacity style={styles.button} onPress={onOpen} accessibilityRole="button" accessibilityLabel="Show lyrics">
        <Text style={styles.buttonText}>Show lyrics</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: SIZES.md,
    borderRadius: 16,
    padding: SIZES.md,
    backgroundColor: 'rgba(18,18,22,0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  label: { fontFamily: FONTS.medium, fontSize: 10, letterSpacing: 1.4, color: 'rgba(255,255,255,0.55)', marginBottom: SIZES.sm },
  lines: { maxHeight: 96, overflow: 'hidden' },
  line: { fontFamily: FONTS.medium, fontSize: 16, lineHeight: 25, color: 'rgba(255,255,255,0.58)', marginBottom: 2 },
  activeLine: { color: THEME.text.primary },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 42 },
  button: {
    alignSelf: 'flex-start',
    marginTop: SIZES.sm,
    paddingHorizontal: SIZES.md,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  buttonText: { fontFamily: FONTS.bold, fontSize: 13, color: '#0B0B0D' },
});
