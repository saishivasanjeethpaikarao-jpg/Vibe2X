import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, Pause, Play, SkipForward } from 'lucide-react-native';
import { COLORS, FONTS, SIZES, THEME } from '../constants/theme';
import { usePlayer, useProgress } from '../hooks/usePlayer';
import { Lyrics, LyricsService } from '../services/LyricsService';

type State = 'loading' | 'ready' | 'empty';

/**
 * Lyrics, as their own screen: the artwork blurred behind the words, the line
 * being sung in front. Timing comes from the provider and is never invented, so
 * when a provider only has plain lyrics the screen says so instead of guessing
 * which line is current.
 */
export default function LyricsScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { currentTrack, isPlaying, togglePlayPause, next } = usePlayer();
  const { position } = useProgress();
  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const [state, setState] = useState<State>('loading');
  const scroll = useRef<ScrollView>(null);
  const lineOffsets = useRef<number[]>([]);

  useEffect(() => {
    if (!currentTrack) { setState('empty'); return; }
    let alive = true;
    setState('loading');
    const controller = new AbortController();
    void LyricsService.get(currentTrack, controller.signal).then((result) => {
      if (!alive) return;
      setLyrics(result);
      setState(result ? 'ready' : 'empty');
    });
    return () => { alive = false; controller.abort(); };
  }, [currentTrack?.id]);

  const active = useMemo(
    () => LyricsService.activeLineIndex(lyrics, position),
    [lyrics, position]
  );

  useEffect(() => {
    if (active < 0) return;
    const offset = lineOffsets.current[active];
    if (offset === undefined) return;
    scroll.current?.scrollTo({ y: Math.max(0, offset - 160), animated: true });
  }, [active]);

  return (
    <View style={styles.container}>
      {!!currentTrack?.albumImageUrl && (
        <Image source={{ uri: currentTrack.albumImageUrl }} style={StyleSheet.absoluteFill} blurRadius={60} />
      )}
      <View style={styles.scrim} />

      <View style={[styles.header, { paddingTop: insets.top + SIZES.sm }]}>
        <TouchableOpacity
          style={styles.close}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Close lyrics"
        >
          <ChevronDown color={COLORS.text.primary} size={26} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>LYRICS</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>{currentTrack?.title ?? 'Nothing playing'}</Text>
        </View>
        <View style={styles.close} />
      </View>

      {state === 'loading' && (
        <View style={styles.center}><ActivityIndicator color={COLORS.text.secondary} /></View>
      )}

      {state === 'empty' && (
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>No lyrics for this song</Text>
          <Text style={styles.emptyBody}>
            {LyricsService.providerName
              ? 'The lyrics service does not have this track yet.'
              : 'No lyrics source is configured in this build.'}
          </Text>
        </View>
      )}

      {state === 'ready' && lyrics && (
        <ScrollView
          ref={scroll}
          style={styles.lines}
          contentContainerStyle={styles.linesContent}
          showsVerticalScrollIndicator={false}
        >
          {!lyrics.synced && (
            <Text style={styles.unsyncedNote}>Plain lyrics · no timing supplied for this song</Text>
          )}
          {lyrics.lines.map((line, index) => {
            const isActive = index === active;
            return (
              <Text
                key={`${index}-${line.text.slice(0, 12)}`}
                onLayout={(event) => { lineOffsets.current[index] = event.nativeEvent.layout.y; }}
                style={[
                  styles.line,
                  lyrics.synced && !isActive && styles.lineIdle,
                  isActive && styles.lineActive,
                ]}
              >
                {line.text}
              </Text>
            );
          })}
          <Text style={styles.credit}>Lyrics from {lyrics.source}</Text>
        </ScrollView>
      )}

      <View style={[styles.transport, { paddingBottom: insets.bottom + SIZES.md }]}>
        <View style={styles.transportCopy}>
          <Text style={styles.transportTitle} numberOfLines={1}>{currentTrack?.title ?? 'Nothing playing'}</Text>
          <Text style={styles.transportArtist} numberOfLines={1}>{currentTrack?.artist.name ?? ''}</Text>
        </View>
        <TouchableOpacity
          style={styles.transportButton}
          onPress={togglePlayPause}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <Pause color={COLORS.text.primary} size={24} /> : <Play color={COLORS.text.primary} size={24} />}
        </TouchableOpacity>
        <TouchableOpacity style={styles.transportButton} onPress={next} accessibilityRole="button" accessibilityLabel="Next track">
          <SkipForward color={COLORS.text.primary} size={24} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.background.primary },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SIZES.md, paddingBottom: SIZES.sm },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, alignItems: 'center' },
  eyebrow: { fontFamily: FONTS.medium, fontSize: 10, letterSpacing: 1.8, color: COLORS.text.secondary },
  headerTitle: { fontFamily: FONTS.bold, fontSize: 16, color: COLORS.text.primary, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SIZES.xl },
  emptyTitle: { fontFamily: FONTS.bold, fontSize: 18, color: COLORS.text.primary, marginBottom: SIZES.sm },
  emptyBody: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: COLORS.text.secondary, textAlign: 'center' },
  lines: { flex: 1 },
  linesContent: { paddingHorizontal: SIZES.lg, paddingVertical: SIZES.xl },
  unsyncedNote: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.text.muted, marginBottom: SIZES.lg },
  line: { fontFamily: FONTS.bold, fontSize: 22, lineHeight: 32, color: COLORS.text.primary, marginBottom: SIZES.md },
  lineIdle: { color: 'rgba(255,255,255,0.45)', fontFamily: FONTS.medium, fontSize: 20, lineHeight: 30 },
  lineActive: { color: COLORS.text.primary },
  credit: { fontFamily: FONTS.regular, fontSize: 11, color: COLORS.text.muted, marginTop: SIZES.xl },
  transport: {
    flexDirection: 'row', alignItems: 'center', gap: SIZES.sm,
    paddingHorizontal: SIZES.lg, paddingTop: SIZES.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.border.glass,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  transportCopy: { flex: 1, minWidth: 0 },
  transportTitle: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  transportArtist: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.text.secondary, marginTop: 2 },
  transportButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
