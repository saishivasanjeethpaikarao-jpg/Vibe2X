import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, ChevronLeft, Play, Plus } from 'lucide-react-native';
import { COLORS, FONTS, SIZES, THEME } from '../constants/theme';
import { Track } from '../core/types';
import { readJson, STORAGE_KEYS, writeJson } from '../core/storage';
import { MusicService } from '../services/MusicService';
import { useLibrary } from '../hooks/useLibrary';
import { usePlayer } from '../hooks/usePlayer';
import { useTheme } from '../theme/ThemeProvider';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { TrackRow } from '../components/lists/TrackRow';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { useSnackbar } from '../components/common/SnackbarContext';
import { useOfflineDownloads } from '../hooks/useOfflineDownloads';

type ArtistParams = { artistId?: string; name: string; imageUrl?: string };

const sameArtist = (track: Track, name: string) =>
  track.artist.name.trim().toLowerCase() === name.trim().toLowerCase();

/**
 * An artist, built from what Vibe2X actually knows.
 *
 * Songs and artwork come from the user's own library and from the catalogue.
 * The facts line is counted, never estimated: there is no artist-bio or
 * listener-count source in the app, so those lines are absent rather than
 * invented.
 */
export default function ArtistScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { show } = useSnackbar();
  const { liked, playlists, history } = useLibrary();
  const { playTrack, currentTrack, isPlaying } = usePlayer();
  const { completed } = useOfflineDownloads();
  const params = (route.params ?? {}) as ArtistParams;
  const name = params.name;

  const [catalogue, setCatalogue] = useState<Track[]>([]);
  const [related, setRelated] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [following, setFollowing] = useState(false);
  /** Track whose "add to playlist" sheet is open. */
  const [addingTrack, setAddingTrack] = useState<Track | null>(null);

  const librarySongs = useMemo(() => {
    const all = [
      ...liked,
      ...playlists.flatMap((playlist) => playlist.tracks),
      ...history.map((entry) => entry.track),
    ].filter((track) => sameArtist(track, name));
    return [...new Map(all.map((track) => [track.id, track])).values()];
  }, [liked, playlists, history, name]);

  const songs = useMemo(() => {
    const merged = [...librarySongs, ...catalogue.filter((track) => sameArtist(track, name))];
    return [...new Map(merged.map((track) => [track.id, track])).values()];
  }, [librarySongs, catalogue, name]);

  const others = useMemo(() => {
    const pool = [...history.map((entry) => entry.track), ...liked].filter((track) => !sameArtist(track, name));
    return [...new Map(pool.map((track) => [track.id, track])).values()].slice(0, 12);
  }, [history, liked, name]);

  useEffect(() => {
    let live = true;
    void readJson<Record<string, boolean>>(STORAGE_KEYS.followedArtists, {}).then((saved) => {
      if (live) setFollowing(Boolean(saved?.[name]));
    });
    return () => { live = false; };
  }, [name]);

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setLoading(true);
    void (async () => {
      try {
        const tracks = params.artistId
          ? await MusicService.getArtistTracks(params.artistId, controller.signal).catch(() => [])
          : [];
        if (!live) return;
        setCatalogue(tracks);
        const seed = tracks[0] ?? librarySongs[0];
        const near = seed ? await MusicService.getRelated(seed, controller.signal).catch(() => []) : [];
        if (!live) return;
        setRelated(near.filter((track) => !sameArtist(track, name)).slice(0, 10));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.artistId, name]);

  const hero = params.imageUrl ?? songs[0]?.albumImageUrl;
  const similar = related.length ? related : others;
  const savedOffline = songs.filter((track) => completed.some((record) => record.trackId === track.id)).length;
  const albums = new Set(songs.map((track) => track.album).filter(Boolean)).size;

  const toggleFollow = async () => {
    const saved = await readJson<Record<string, boolean>>(STORAGE_KEYS.followedArtists, {});
    const next = { ...(saved ?? {}) };
    if (following) delete next[name]; else next[name] = true;
    const ok = await writeJson(STORAGE_KEYS.followedArtists, next);
    if (!ok) { show('Could not save that follow'); return; }
    setFollowing(!following);
  };

  const play = (list: Track[]) => {
    if (!list.length) return;
    playTrack(list[0], { tracks: list, label: `Artist • ${name}` });
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + SIZES.xxl }} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <MusicArtwork uri={hero} style={styles.heroArt} iconSize={64} label={name} />
          <LinearGradient
            colors={['rgba(9,9,12,0)', 'rgba(9,9,12,0.55)', THEME.background.primary]}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={[styles.topBar, { paddingTop: insets.top + SIZES.xs }]}>
            <TouchableOpacity style={styles.roundButton} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back">
              <ChevronLeft color={THEME.text.primary} size={24} />
            </TouchableOpacity>
          </View>
          <View style={styles.heroCopy}>
            <Text style={styles.eyebrow}>ARTIST</Text>
            <Text style={styles.heroName} numberOfLines={2}>{name}</Text>
            <Text style={styles.heroFacts}>
              {librarySongs.length ? 'In your library' : 'Not in your library yet'}
            </Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.playButton, { backgroundColor: theme.accent }]}
            onPress={() => play(songs)}
            disabled={!songs.length}
            accessibilityRole="button"
            accessibilityLabel={`Play songs by ${name}`}
          >
            <Play color="#0B0B0D" size={18} fill="#0B0B0D" />
            <Text style={styles.playText}>Play</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.followButton, following && { borderColor: theme.accent }]}
            onPress={() => { void toggleFollow(); }}
            accessibilityRole="button"
            accessibilityLabel={following ? `Unfollow ${name}` : `Follow ${name}`}
            accessibilityState={{ selected: following }}
          >
            {following ? <Check color={theme.accent} size={16} /> : <Plus color={THEME.text.primary} size={16} />}
            <Text style={[styles.followText, following && { color: theme.accent }]}>{following ? 'Following' : 'Follow'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>About the artist</Text>
          <View style={styles.statRow}>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{songs.length}</Text>
              <Text style={styles.statLabel}>{songs.length === 1 ? 'Song' : 'Songs'}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{savedOffline}</Text>
              <Text style={styles.statLabel}>Saved offline</Text>
            </View>
            {albums > 0 && (
              <View style={styles.stat}>
                <Text style={styles.statValue}>{albums}</Text>
                <Text style={styles.statLabel}>{albums === 1 ? 'Album' : 'Albums'}</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Songs</Text>
        </View>
        {songs.length === 0 && !loading ? (
          <Text style={styles.empty}>Nothing by {name} yet. Play a song to bring it in.</Text>
        ) : (
          songs.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isPlaying={currentTrack?.id === track.id && isPlaying}
              onPress={() => playTrack(track, { tracks: songs, label: `Artist • ${name}` })}
              onAddToPlaylist={setAddingTrack}
            />
          ))
        )}

        <View style={styles.exploreRow}>
          <TouchableOpacity style={styles.exploreCard} onPress={() => play(songs)} accessibilityRole="button" accessibilityLabel={`Songs by ${name}`}>
            <View style={styles.exploreArtStack}>
              <MusicArtwork uri={songs[0]?.albumImageUrl} style={styles.exploreArt} iconSize={22} label={name} />
              {songs[1] && <MusicArtwork uri={songs[1].albumImageUrl} style={styles.exploreArt} iconSize={22} label={name} />}
            </View>
            <Text style={styles.exploreLabel} numberOfLines={2}>Songs by {name}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.exploreCard}
            onPress={() => play(similar)}
            disabled={!similar.length}
            accessibilityRole="button"
            accessibilityLabel={`Similar to ${name}`}
          >
            <View style={styles.exploreArtStack}>
              <MusicArtwork uri={similar[0]?.albumImageUrl} style={styles.exploreArt} iconSize={22} label={similar[0]?.artist.name} />
              {similar[1] && <MusicArtwork uri={similar[1].albumImageUrl} style={styles.exploreArt} iconSize={22} label={similar[1].artist.name} />}
            </View>
            <Text style={styles.exploreLabel} numberOfLines={2}>Similar to {name}</Text>
            <Text style={styles.exploreMeta} numberOfLines={1}>{related.length ? 'More like this' : 'From your library'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Credits</Text>
          <View style={styles.creditRow}>
            <View style={styles.creditCopy}>
              <Text style={styles.creditName} numberOfLines={1}>{name}</Text>
              <Text style={styles.creditRole}>Main Artist</Text>
            </View>
            <TouchableOpacity
              style={[styles.followSmall, following && { borderColor: theme.accent }]}
              onPress={() => { void toggleFollow(); }}
              accessibilityRole="button"
              accessibilityLabel={following ? `Unfollow ${name}` : `Follow ${name}`}
            >
              <Text style={[styles.creditRole, following && { color: theme.accent }]}>{following ? 'Following' : 'Follow'}</Text>
            </TouchableOpacity>
          </View>
          {!!songs[0]?.album && (
            <View style={styles.creditRow}>
              <View style={styles.creditCopy}>
                <Text style={styles.creditName} numberOfLines={1}>{songs[0].album}</Text>
                <Text style={styles.creditRole}>Album</Text>
              </View>
            </View>
          )}
        </View>
      </ScrollView>
      <AddToPlaylistSheet track={addingTrack} onClose={() => setAddingTrack(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.background.primary },
  hero: { height: 320, justifyContent: 'flex-end' },
  heroArt: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  topBar: { position: 'absolute', top: 0, left: SIZES.md, right: SIZES.md, flexDirection: 'row' },
  roundButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  heroCopy: { paddingHorizontal: SIZES.md, paddingBottom: SIZES.md },
  eyebrow: { fontFamily: FONTS.medium, fontSize: 10, letterSpacing: 1.6, color: 'rgba(255,255,255,0.7)' },
  heroName: { fontFamily: FONTS.bold, fontSize: 34, color: COLORS.text.primary, marginTop: 4 },
  heroFacts: { fontFamily: FONTS.regular, fontSize: 13, color: 'rgba(255,255,255,0.72)', marginTop: 4 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, paddingHorizontal: SIZES.md, marginTop: SIZES.sm },
  playButton: { flexDirection: 'row', alignItems: 'center', gap: SIZES.xs, paddingHorizontal: SIZES.lg, minHeight: 44, borderRadius: 999 },
  playText: { fontFamily: FONTS.bold, fontSize: 15, color: '#0B0B0D' },
  followButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: SIZES.md, minHeight: 44, borderRadius: 999, borderWidth: 1, borderColor: COLORS.glassBorder },
  followText: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  card: { marginTop: SIZES.md, marginHorizontal: SIZES.md, padding: SIZES.md, borderRadius: SIZES.radius.md, backgroundColor: THEME.surface.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder },
  cardTitle: { fontFamily: FONTS.bold, fontSize: 17, color: THEME.text.primary },
  statRow: { flexDirection: 'row', marginTop: SIZES.sm, gap: SIZES.lg },
  stat: { minWidth: 64 },
  statValue: { fontFamily: FONTS.bold, fontSize: 20, color: THEME.text.primary },
  statLabel: { fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary, marginTop: 1 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SIZES.md, marginTop: SIZES.lg, marginBottom: SIZES.xs },
  sectionTitle: { fontFamily: FONTS.bold, fontSize: 19, color: THEME.text.primary },
  empty: { fontFamily: FONTS.regular, fontSize: 14, color: THEME.text.secondary, paddingHorizontal: SIZES.md, paddingVertical: SIZES.sm },
  exploreRow: { flexDirection: 'row', gap: SIZES.sm, paddingHorizontal: SIZES.md, marginTop: SIZES.lg },
  exploreCard: { flex: 1, borderRadius: SIZES.radius.md, backgroundColor: THEME.surface.raised, padding: SIZES.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder },
  exploreArtStack: { flexDirection: 'row' },
  exploreArt: { width: 56, height: 56, borderRadius: 8, marginRight: -18 },
  exploreLabel: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.primary, marginTop: SIZES.sm },
  exploreMeta: { fontFamily: FONTS.regular, fontSize: 11, color: THEME.text.secondary, marginTop: 2 },
  creditRow: { flexDirection: 'row', alignItems: 'center', marginTop: SIZES.sm },
  creditCopy: { flex: 1 },
  creditName: { fontFamily: FONTS.medium, fontSize: 15, color: THEME.text.primary },
  creditRole: { fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary, marginTop: 1 },
  followSmall: { minHeight: 34, minWidth: 84, paddingHorizontal: SIZES.sm, borderRadius: 999, borderWidth: 1, borderColor: COLORS.glassBorder, alignItems: 'center', justifyContent: 'center' },
});
