import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Image,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ChevronDown, ChevronLeft, Check, ExternalLink, FileText, FolderOpen, Link2, Play, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, FONTS, SIZES, THEME } from '../constants/theme';
import { AppError, messageFor } from '../core/errors';
import { useSnackbar } from '../components/common/SnackbarContext';
import { useLibrary } from '../hooks/useLibrary';
import { MusicService } from '../services/MusicService';
import { Track } from '../core/types';
import { LiquidSheet } from '../components/liquid/LiquidSheet';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { playlistImportEngine } from '../features/playlistImport/runtime';
import { pickPlaylistFiles } from '../features/playlistImport/filePicker';
import { parsePlaylistFile, PlaylistColumnMappingRequired } from '../features/playlistImport/fileSource';
import { flushWrite, readJson, removeKey, writeJson, STORAGE_KEYS } from '../core/storage';
import {
  ImportProgress,
  PreparedImport,
  SourcePlaylist,
  SpotifyTrackMatch,
} from '../features/playlistImport/types';

type ImportRoute = RouteProp<{ ImportPlaylist: { url?: string } | undefined }, 'ImportPlaylist'>;
type ImportNavigation = NativeStackNavigationProp<{
  ImportPlaylist: { url?: string } | undefined;
  Playlist: { playlistId: string };
}>;
type Phase = 'idle' | 'picking' | 'fetching' | 'matching' | 'preview' | 'review' | 'saving' | 'success';
const SPOTIFY_LOGO = require('../../assets/spotify-full-logo-white.png');
// The label has to match the state: a row that is already chosen says so, and a
// row with more than one plausible result says it is a choice, never "strong".
function reviewLabel(match: SpotifyTrackMatch): string {
  if (match.selectedTrack && match.reviewed) return 'Strong match · chosen';
  if (match.alternatives.length > 1) return `${match.alternatives.length} versions found · choose one`;
  if (match.confidence === 'MEDIUM') return 'Possible match · choose one';
  return 'Weak match · choose one';
}

import { SpotifyLibraryCard } from '../components/import/SpotifyLibraryCard';
const SPOTIFY_EXPORT_URL = 'https://exportify.app/';
const TUNEMYMUSIC_URL = 'https://www.tunemymusic.com/';

export default function ImportPlaylistScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const navigation = useNavigation<ImportNavigation>();
  const { show: showSnackbar } = useSnackbar();
  const route = useRoute<ImportRoute>();
  const { playlists, createImportedPlaylist, createPlaylist, deletePlaylist } = useLibrary();
  const abortRef = useRef<AbortController | null>(null);
  const savingRef = useRef(false);

  const sharedUrl = route.params?.url ?? '';
  const [url, setUrl] = useState(
    playlistImportEngine.detect(sharedUrl)?.source === 'youtube' ? sharedUrl : ''
  );
  const [fileOrigin, setFileOrigin] = useState<'spotify' | 'other'>('other');
  const [howOpen, setHowOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [sourcePlaylist, setSourcePlaylist] = useState<SourcePlaylist | null>(null);
  const [matches, setMatches] = useState<SpotifyTrackMatch[]>([]);
  const [playlistName, setPlaylistName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [columnIssue, setColumnIssue] = useState<PlaylistColumnMappingRequired | null>(null);
  const [titleColumn, setTitleColumn] = useState(0);
  const [artistColumn, setArtistColumn] = useState<number | null>(1);
  const [firstRowHeaders, setFirstRowHeaders] = useState(false);

  const parsed = useMemo(() => playlistImportEngine.detect(url), [url]);
  const youtubeDetected = parsed?.source === 'youtube';
  const collision = useMemo(
    () => (sourcePlaylist ? playlistImportEngine.collisionFor(sourcePlaylist, playlists) : null),
    [sourcePlaylist, playlists]
  );
  const nameTaken = useMemo(
    () =>
      playlists.some(
        (playlist) =>
          playlist.name.trim().toLocaleLowerCase() === playlistName.trim().toLocaleLowerCase()
      ),
    [playlistName, playlists]
  );
  const prepared = useMemo<PreparedImport | null>(() => {
    if (!sourcePlaylist) return null;
    return sourcePlaylist.source === 'youtube'
      ? playlistImportEngine.prepareYouTube(sourcePlaylist)
      : playlistImportEngine.prepareMatched(sourcePlaylist, matches);
  }, [sourcePlaylist, matches]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // A draft is written as matches arrive, so a killed app resumes with the
  // work it already paid for instead of starting the 108 rows again.
  const DRAFT_KEY = 'import-draft';
  const [resumed, setResumed] = useState(false);

  useEffect(() => {
    if (!sourcePlaylist || !matches.length) return;
    void writeJson(DRAFT_KEY, {
      playlist: sourcePlaylist,
      matches,
      name: playlistName,
      at: Date.now(),
    });
  }, [sourcePlaylist, matches, playlistName]);

  useEffect(() => {
    let alive = true;
    void readJson<{ playlist: SourcePlaylist; matches: SpotifyTrackMatch[]; name: string; at: number } | null>(DRAFT_KEY, null)
      .then((draft) => {
        if (!alive || !draft || !draft.matches?.length) return;
        // A draft older than a day is stale enough that resuming it would be a
        // surprise rather than a kindness.
        if (Date.now() - draft.at > 24 * 60 * 60 * 1000) { void removeKey(DRAFT_KEY); return; }
        setSourcePlaylist(draft.playlist);
        setMatches(draft.matches);
        setPlaylistName(draft.name);
        setResumed(true);
        setPhase(draft.matches.some((match) => match.alternatives.length > 0) ? 'review' : 'preview');
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const announcements: Partial<Record<Phase, string>> = {
      picking: 'Choose a playlist file',
      fetching: 'Loading playlist',
      matching: 'Matching playlist tracks',
      preview: 'Playlist import preview ready',
      review: 'Review playlist matches',
      saving: 'Saving playlist',
      success: 'Playlist imported',
    };
    const announcement = announcements[phase];
    if (announcement) AccessibilityInfo.announceForAccessibility(announcement);
  }, [phase]);

  const reset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('idle');
    setProgress(null);
    setSourcePlaylist(null);
    setMatches([]);
    setPlaylistName('');
    setError(null);
    setSavedId(null);
    setColumnIssue(null);
    savingRef.current = false;
  };

  const startImport = async () => {
    if (!parsed || parsed.source !== 'youtube' || phase !== 'idle' || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setSourcePlaylist(null);
    setMatches([]);
    setPhase('fetching');
    setProgress({ phase: 'fetching', loaded: 0 });

    try {
      const fetched = await playlistImportEngine.fetch(parsed, controller.signal, setProgress);
      if (controller.signal.aborted) return;
      setSourcePlaylist(fetched);
      const nextCollision = playlistImportEngine.collisionFor(fetched, playlists);
      setPlaylistName(nextCollision.suggestedName);

      setPhase('preview');
    } catch (cause) {
      if (!controller.signal.aborted) {
        const text = messageFor(cause);
        setError(text);
        showSnackbar(text);
      }
      else setError('Import cancelled. Nothing was saved.');
      setPhase('idle');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const matchFile = async (fetched: SourcePlaylist, controller: AbortController) => {
    setColumnIssue(null);
    setSourcePlaylist(fetched);
    setPlaylistName(playlistImportEngine.collisionFor(fetched, playlists).suggestedName);
    setMatches([]);
    setPhase('matching');
    setProgress({ phase: 'matching', completed: 0, total: fetched.tracks.length });
    const resolved = await playlistImportEngine.matchMetadata(fetched, controller.signal, setProgress, (diagnostics) => {
      if (__DEV__ || process.env.EXPO_PUBLIC_IMPORT_QA_TIMING === '1') {
        console.info('[playlist-import] QA_MATCH', diagnostics);
      }
    });
    if (controller.signal.aborted) return;
    setMatches(resolved);
    // Nothing is written before review, so a file import goes straight to the
    // row-by-row check whenever there is anything to check.
    setPhase(resolved.some((match) => match.alternatives.length > 0) ? 'review' : 'preview');
  };

  const chooseFile = async (origin: 'spotify' | 'other') => {
    if (phase !== 'idle' || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setFileOrigin(origin);
    setError(null);
    setColumnIssue(null);
    setPhase('picking');
    try {
      const fetched = await pickPlaylistFiles();
      if (controller.signal.aborted) return;
      if (!fetched) { setPhase('idle'); return; }
      await matchFile(fetched, controller);
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof PlaylistColumnMappingRequired) {
          setColumnIssue(cause);
          setTitleColumn(0);
          setArtistColumn(cause.columns.length > 1 ? 1 : null);
          setFirstRowHeaders(false);
          setPhase('idle');
          return;
        }
        const text = cause instanceof AppError
          ? messageFor(cause)
          : 'Could not read that file. Choose a CSV or TXT playlist export and try again.';
        setError(text);
        showSnackbar(text);
        setSourcePlaylist(null);
        setMatches([]);
        setPhase('idle');
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const confirmColumns = async () => {
    if (!columnIssue || phase !== 'idle' || titleColumn === artistColumn) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setPhase('picking');
    try {
      const fetched = parsePlaylistFile(columnIssue.fileName, columnIssue.contents, {
        mimeType: columnIssue.mimeType,
        mapping: { titleIndex: titleColumn, artistIndex: artistColumn, hasHeader: firstRowHeaders },
      });
      await matchFile(fetched, controller);
    } catch (cause) {
      if (!controller.signal.aborted) {
        const text = messageFor(cause);
        setError(text);
        showSnackbar(text);
        setPhase('idle');
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const cancelActive = () => {
    void removeKey(DRAFT_KEY);
    setResumed(false);
    abortRef.current?.abort();
    abortRef.current = null;
    setProgress(null);
    setSourcePlaylist(null);
    setMatches([]);
    setPlaylistName('');
    setColumnIssue(null);
    setError('Import cancelled. Nothing was saved.');
    setPhase('idle');
  };

  const retryTemporary = async () => {
    if (!sourcePlaylist || abortRef.current || phase !== 'preview') return;
    const failed = matches.filter((match) => match.failureReason === 'NETWORK_TIMEOUT' || match.failureReason === 'PROVIDER_ERROR');
    if (!failed.length) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('matching');
    setProgress({ phase: 'matching', completed: 0, total: failed.length });
    try {
      const retried = await playlistImportEngine.matchMetadata(
        { ...sourcePlaylist, tracks: failed.map((match) => match.source) }, controller.signal, setProgress
      );
      if (controller.signal.aborted) return;
      const byKey = new Map(retried.map((match) => [match.source.key, match]));
      setMatches((current) => current.map((match) => byKey.get(match.source.key) ?? match));
      setPhase('preview');
    } catch (cause) {
      if (!controller.signal.aborted) { setError(messageFor(cause)); setPhase('preview'); }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  // A row the matcher could not resolve is not a dead end: he can search for it
  // and pick the right result, which is what makes 108 in, 108 out possible.
  const [manualFor, setManualFor] = useState<SpotifyTrackMatch | null>(null);
  const [manualQuery, setManualQuery] = useState('');
  const [manualResults, setManualResults] = useState<Track[]>([]);
  const [manualBusy, setManualBusy] = useState(false);

  const searchForMatch = async (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setManualBusy(true);
    try {
      const found = await MusicService.search(trimmed, { limit: 10 });
      setManualResults(found.tracks);
    } catch {
      setManualResults([]);
      showSnackbar('Could not search just now. Try again.');
    } finally {
      setManualBusy(false);
    }
  };

  const openManual = (match: SpotifyTrackMatch) => {
    setManualFor(match);
    const query = [match.source.title, ...match.source.artists].filter(Boolean).join(' ');
    setManualQuery(query);
    setManualResults([]);
    void searchForMatch(query);
  };

  const applyManual = (track: Track) => {
    if (!manualFor) return;
    const key = manualFor.source.key;
    setMatches((current) => current.map((match) => match.source.key !== key ? match : {
      ...match,
      alternatives: [{ track, score: 1, confidence: 'HIGH', reasons: ['picked by hand'] }],
      selectedTrack: track,
      reviewed: true,
      failureReason: undefined,
    }));
    setManualFor(null);
    setManualResults([]);
  };

  const setMatchChoice = (key: string, trackId: string | null) => {
    setMatches((current) =>
      current.map((match) => {
        if (match.source.key !== key) return match;
        const selected = trackId
          ? match.alternatives.find((candidate) => candidate.track.id === trackId)?.track ?? null
          : null;
        return { ...match, selectedTrack: selected, reviewed: true };
      })
    );
  };

  const save = async () => {
    if (savingRef.current || !sourcePlaylist || !prepared || !playlistName.trim() || nameTaken) return;
    if (!prepared.tracks.length) {
      setError('No playable tracks are selected. Review matches before saving.');
      return;
    }

    savingRef.current = true;
    setPhase('saving');
    let createdId: string | null = null;
    try {
      const saved = sourcePlaylist.source === 'file'
        ? createPlaylist(playlistName, prepared.tracks)
        : createImportedPlaylist(
        playlistName,
        prepared.tracks,
        {
          provider: sourcePlaylist.source,
          browseId: sourcePlaylist.sourcePlaylistId,
          url: sourcePlaylist.sourcePlaylistUrl,
          importedAt: Date.now(),
        },
        {
          description: sourcePlaylist.description,
          creator:
            sourcePlaylist.source === 'spotify'
              ? `Spotify · ${sourcePlaylist.creator}`
              : sourcePlaylist.creator,
          // Spotify artwork is not copied or cropped. The resulting local
          // playlist uses artwork from its resolved playable Vibe2X track.
          coverImageUrl: prepared.tracks[0]?.albumImageUrl ?? '',
        },
        { allowSourceCopy: Boolean(collision?.sameSource) }
      );
      createdId = saved.id;
      if (!(await flushWrite(STORAGE_KEYS.playlists))) throw new Error('Playlist storage failed');
      setSavedId(saved.id);
      // Saved means the draft has done its job.
      void removeKey(DRAFT_KEY);
      setPhase('success');
      showSnackbar(`Playlist imported · ${prepared.tracks.length} songs added`);
    } catch (cause) {
      if (createdId) deletePlaylist(createdId);
      savingRef.current = false;
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[playlist-import] SAVE', cause instanceof Error ? cause.name : 'unknown');
      setError(cause instanceof AppError ? messageFor(cause) : 'Could not save this playlist. Please try again.');
      setPhase('preview');
    }
  };

  // Every row with a candidate goes through review. Strong matches arrive
  // preselected, but nothing reaches the library until it is confirmed here.
  const reviewItems = matches;
  const reviewUndecided = matches.filter((match) => match.alternatives.length > 0 && !match.reviewed);
  const reviewChosen = matches.filter((match) => match.reviewed && match.selectedTrack).length;
  const notFoundItems = matches.filter((match) => match.confidence === 'NO_MATCH' && match.failureReason !== 'NETWORK_TIMEOUT' && match.failureReason !== 'PROVIDER_ERROR');
  const temporaryItems = matches.filter((match) => match.failureReason === 'NETWORK_TIMEOUT' || match.failureReason === 'PROVIDER_ERROR');
  const isWorking = phase === 'picking' || phase === 'fetching' || phase === 'matching';
  const contentWidth = Math.min(Math.max(width - SIZES.lg * 2, 0), 680);

  const openSourceUrl = async () => {
    if (!sourcePlaylist || sourcePlaylist.source === 'file') return;
    try {
      const canOpen = await Linking.canOpenURL(sourcePlaylist.sourcePlaylistUrl);
      if (!canOpen) throw new Error('Unsupported external URL');
      await Linking.openURL(sourcePlaylist.sourcePlaylistUrl);
    } catch {
      setError(`Couldn't open the original ${sourcePlaylist.source === 'spotify' ? 'Spotify' : 'YouTube'} playlist.`);
    }
  };

  const openExternal = async (target: string) => {
    try {
      await Linking.openURL(target);
    } catch {
      const text = 'Could not open your browser. Try the export link from a browser on your device.';
      setError(text);
      showSnackbar(text);
    }
  };

  const renderReviewItem = ({ item: match }: { item: SpotifyTrackMatch }) => (
    <View style={styles.reviewItem} accessibilityLabel={`${match.source.title} by ${match.source.artists.join(', ')}`}>
      <Text style={styles.reviewSourceTitle}>{match.source.title}</Text>
      <Text style={styles.reviewSourceArtist}>
        {match.source.artists.join(', ') || 'No artist in the file'}
        {match.source.album ? ` · ${match.source.album}` : ''}
      </Text>
      {match.alternatives.length === 0 ? (
        <>
          <Text style={styles.reviewMissing}>
            {match.failureReason === 'NETWORK_TIMEOUT' || match.failureReason === 'PROVIDER_ERROR'
              ? 'Search failed for this row after several tries.'
              : 'No Vibe2X result for this row.'}
          </Text>
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => openManual(match)}
            accessibilityRole="button"
            accessibilityLabel={`Find ${match.source.title} yourself`}
          >
            <Text style={styles.secondaryButtonText}>Find it myself</Text>
          </TouchableOpacity>
        </>
      ) : (
        <Text style={styles.confidence}>{reviewLabel(match)}</Text>
      )}
      {match.alternatives.map((candidate) => {
        const selected = match.selectedTrack?.id === candidate.track.id && match.reviewed;
        return (
          <TouchableOpacity
            key={candidate.track.id}
            style={[styles.alternative, selected && styles.alternativeSelected]}
            onPress={() => setMatchChoice(match.source.key, candidate.track.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${candidate.track.title} by ${candidate.track.artist.name}, ${Math.round(candidate.score * 100)} percent match`}
          >
            <View style={styles.alternativeText}>
              <Text style={styles.alternativeTitle} numberOfLines={2}>
                {candidate.track.title}
              </Text>
              <Text style={styles.alternativeArtist} numberOfLines={1}>
                {candidate.track.artist.name} · {Math.round(candidate.score * 100)}%
              </Text>
              {Boolean(candidate.track.language || candidate.track.album) && (
                <Text style={styles.alternativeMeta} numberOfLines={1}>
                  {[candidate.track.language, candidate.track.album].filter(Boolean).join(' · ')}
                </Text>
              )}
            </View>
            {selected && <Check color={COLORS.accent.magenta} size={20} />}
          </TouchableOpacity>
        );
      })}
      {match.alternatives.length > 0 && (
        <TouchableOpacity
          style={styles.skipButton}
          onPress={() => setMatchChoice(match.source.key, null)}
          accessibilityRole="radio"
          accessibilityState={{ selected: match.reviewed && !match.selectedTrack }}
        >
          <Text style={styles.skipButtonText}>
            {match.reviewed && !match.selectedTrack ? 'Skipped' : 'Skip this track'}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.topBar, { paddingTop: insets.top + SIZES.sm }]}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => (isWorking ? cancelActive() : navigation.goBack())}
          accessibilityRole="button"
          accessibilityLabel={isWorking ? 'Cancel import' : 'Go back'}
        >
          {isWorking ? (
            <X color={COLORS.text.primary} size={24} />
          ) : (
            <ChevronLeft color={COLORS.text.primary} size={26} />
          )}
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>Import Playlist</Text>
        <View style={styles.iconButton} />
      </View>

      {phase === 'review' && sourcePlaylist ? (
        <FlatList
          data={reviewItems}
          keyExtractor={(match) => match.source.key}
          renderItem={renderReviewItem}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          windowSize={7}
          contentContainerStyle={[
            styles.content,
            styles.centeredContent,
            { paddingBottom: insets.bottom + SIZES.xxl, width: contentWidth },
          ]}
          ListHeaderComponent={
            <View>
              <Text style={styles.title}>Check every song</Text>
              <Text style={styles.body}>
                The file line is on top, the Vibe2X result below it. Nothing is added until you finish.
              </Text>
              <Text style={styles.reviewProgress} accessibilityLiveRegion="polite">
                {reviewChosen} chosen · {reviewUndecided.length} left to choose · {reviewItems.length} in this file
              </Text>
            </View>
          }
          ListFooterComponent={
            <TouchableOpacity
              style={[styles.primaryButton, reviewUndecided.length || !reviewChosen ? styles.buttonDisabled : null]}
              onPress={() => setPhase('preview')}
              disabled={reviewUndecided.length > 0 || reviewChosen === 0}
            >
              <Text style={styles.primaryButtonText}>
                {reviewUndecided.length
                  ? `${reviewUndecided.length} left to choose`
                  : reviewChosen
                    ? `Continue · ${reviewChosen} song${reviewChosen === 1 ? '' : 's'}`
                    : 'Choose at least one song'}
              </Text>
            </TouchableOpacity>
          }
        />
      ) : (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          styles.centeredContent,
          { paddingBottom: insets.bottom + SIZES.xxl, width: contentWidth },
        ]}
      >
        {phase === 'success' && prepared ? (
          <View style={styles.successBlock} accessibilityLiveRegion="polite">
            <View style={styles.successIcon}>
              <Check color={COLORS.background} size={28} strokeWidth={3} />
            </View>
            <Text style={styles.title}>Playlist imported</Text>
            <Text style={styles.body}>
              Imported {prepared.tracks.length} of{' '}
              {sourcePlaylist?.declaredTrackCount ?? sourcePlaylist?.tracks.length ?? 0} tracks.
            </Text>
            {sourcePlaylist?.source !== 'youtube' && (
              <View style={styles.summaryList}>
                <Summary label="Matched automatically" value={prepared.automaticallyMatched} />
                <Summary label="Chosen during review" value={prepared.reviewedMatches} />
                <Summary label="Couldn’t find" value={prepared.notFoundCount} />
                <Summary label="Temporarily failed" value={prepared.temporaryFailureCount} />
                {prepared.unavailableCount > 0 && <Summary label="Source items skipped" value={prepared.unavailableCount} />}
                {prepared.duplicateCount > 0 && <Summary label="Duplicate matches skipped" value={prepared.duplicateCount} />}
              </View>
            )}
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={() => savedId && navigation.replace('Playlist', { playlistId: savedId })}
            >
              <Text style={styles.primaryButtonText}>Open playlist</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.textButton} onPress={reset}>
              <Text style={styles.textButtonLabel}>Import another</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View>
            <Text style={styles.title}>Bring your music with you.</Text>
            <Text style={styles.body}>Choose how you want to bring a playlist into Vibe2X.</Text>

            {columnIssue && !isWorking && (
              <View style={styles.mappingBlock} accessibilityLiveRegion="polite">
                <Text style={styles.previewName}>Choose file columns</Text>
                <Text style={styles.methodBody}>We couldn't identify the song-title column automatically. Check a sample from your file, then choose which column contains each field.</Text>
                <Text style={styles.mappingSample} numberOfLines={3}>
                  {columnIssue.sample.map((value, index) => `Column ${index + 1}: ${value || '(empty)'}`).join('\n')}
                </Text>
                <Text style={styles.label}>Song title</Text>
                <View style={styles.mappingChoices}>
                  {columnIssue.columns.map((_, index) => (
                    <TouchableOpacity key={`title-${index}`} style={[styles.mappingChoice, titleColumn === index && styles.mappingSelected]}
                      onPress={() => setTitleColumn(index)} accessibilityRole="radio" accessibilityState={{ selected: titleColumn === index }}>
                      <Text style={styles.mappingChoiceText}>Column {index + 1}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.label}>Artist (optional)</Text>
                <View style={styles.mappingChoices}>
                  {[null, ...columnIssue.columns.map((_, index) => index)].map((index) => (
                    <TouchableOpacity key={`artist-${index ?? 'none'}`} style={[styles.mappingChoice, artistColumn === index && styles.mappingSelected]}
                      onPress={() => setArtistColumn(index)} accessibilityRole="radio" accessibilityState={{ selected: artistColumn === index }}>
                      <Text style={styles.mappingChoiceText}>{index === null ? 'None' : `Column ${index + 1}`}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity style={styles.howButton} onPress={() => setFirstRowHeaders((value) => !value)}
                  accessibilityRole="checkbox" accessibilityState={{ checked: firstRowHeaders }}>
                  <Text style={styles.howTitle}>First row contains column names</Text>
                  {firstRowHeaders && <Check size={20} color={COLORS.accent.magenta} />}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.primaryButton, titleColumn === artistColumn && styles.buttonDisabled]}
                  disabled={titleColumn === artistColumn} onPress={() => void confirmColumns()} accessibilityRole="button">
                  <Text style={styles.primaryButtonText}>Continue with these columns</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.textButton} onPress={() => setColumnIssue(null)}>
                  <Text style={styles.textButtonLabel}>Choose another file</Text>
                </TouchableOpacity>
              </View>
            )}

            {!sourcePlaylist && !isWorking && !columnIssue && (
              <View style={styles.methods}>
                <View style={[styles.methodCard, styles.youtubeCard]}>
                  <View style={styles.methodHeading}>
                    <View style={styles.youtubeMark}><Play color="#FFFFFF" fill="#FFFFFF" size={19} /></View>
                    <View style={styles.methodHeadingText}>
                      <Text style={styles.methodTitle}>YouTube / YouTube Music</Text>
                      <Text style={styles.methodKind}>Direct playlist link</Text>
                    </View>
                  </View>
                  <Text style={styles.methodBody}>Paste a YouTube or YouTube Music playlist link and Vibe2X will import it directly.</Text>
                  <View style={styles.inputWrap}>
                    <Link2 color={COLORS.text.secondary} size={20} />
                    <TextInput
                      style={styles.input}
                      value={url}
                      onChangeText={(value) => { setUrl(value); setError(null); }}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      placeholder="Paste playlist link"
                      placeholderTextColor={COLORS.text.secondary}
                      returnKeyType="go"
                      onSubmitEditing={startImport}
                      accessibilityLabel="YouTube playlist link"
                    />
                  </View>
                  {!!url && (
                    <Text style={[styles.linkState, !youtubeDetected && styles.invalidText]} accessibilityLiveRegion="polite">
                      {youtubeDetected ? 'YouTube playlist detected ✓' : parsed?.source === 'spotify' ? 'Use the Spotify file method below.' : 'No playlist found in this link.'}
                    </Text>
                  )}
                  <TouchableOpacity style={[styles.methodPrimary, !youtubeDetected && styles.buttonDisabled]} onPress={startImport} disabled={!youtubeDetected} accessibilityRole="button" accessibilityLabel="Import from YouTube">
                    <Text style={styles.methodPrimaryText}>Import from YouTube</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.methodCard, styles.spotifyCard]}>
                  <View style={styles.methodHeading}>
                    <Image source={SPOTIFY_LOGO} style={styles.spotifyBrand} resizeMode="contain" />
                    <View style={styles.methodHeadingText}>
                      <Text style={styles.methodTitle}>Spotify</Text>
                      <Text style={styles.methodKind}>Sign in, or export a file</Text>
                    </View>
                  </View>
                  <Text style={styles.methodBody}>Exportify is free, open source, and has no track cap. It exports your Liked Songs and every playlist, all in one go.</Text>
                  {playlistImportEngine.detect(sharedUrl)?.source === 'spotify' && (
                    <Text style={styles.externalNote}>Spotify link received. Export that playlist from Exportify, then choose the file here.</Text>
                  )}
                  <ImportStep number="1" title="Export everything" detail="Open Exportify, sign in with Spotify (read-only), then press Export All. It downloads one ZIP with a CSV per playlist plus your Liked Songs." />
                  <ImportStep number="2" title="Unzip on your phone" detail="Open the ZIP in Files and extract it, so every CSV sits in one folder." />
                  <ImportStep number="3" title="Import all of it" detail="Come back here and select every CSV at once. They arrive as one import with one review, not one playlist at a time." />
                  <Text style={styles.externalNote}>Exportify runs in your browser and keeps nothing. Since Spotify's 2026 rule change, playlists you do not own may not be readable there; copy one to your own account first if it is missing. Exportify is not affiliated with Vibe2X.</Text>
                  <TouchableOpacity style={styles.externalButton} onPress={() => void openExternal(SPOTIFY_EXPORT_URL)} accessibilityRole="link" accessibilityLabel="Open Exportify in browser">
                    <Text style={styles.externalButtonText}>Open Exportify</Text><ExternalLink size={18} color={COLORS.text.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.fileButton} onPress={() => void chooseFile('spotify')} accessibilityRole="button" accessibilityLabel="Choose CSV or TXT files exported from Spotify">
                    <FileText size={18} color={COLORS.background} /><Text style={styles.fileButtonText}>Choose CSV files (select all)</Text>
                  </TouchableOpacity>
                  <Text style={[styles.methodKind, styles.signInDivider]}>Or connect Spotify directly</Text>
                  <SpotifyLibraryCard />
                </View>

                <View style={[styles.methodCard, styles.otherCard]}>
                  <View style={styles.methodHeading}>
                    <View style={styles.otherMark}><FolderOpen size={21} color={COLORS.text.primary} /></View>
                    <View style={styles.methodHeadingText}>
                      <Text style={styles.methodTitle}>Another music service</Text>
                      <Text style={styles.methodKind}>File Import · CSV or TXT</Text>
                    </View>
                  </View>
                  <Text style={styles.methodBody}>Coming from Apple Music, Deezer, TIDAL, Amazon Music or somewhere else? Export your playlist as a supported file and bring it into Vibe2X.</Text>
                  <Text style={styles.methodBody}>Export a CSV or TXT playlist file, download it to your device, then choose it here.</Text>
                  <TouchableOpacity style={styles.externalButton} onPress={() => void openExternal(TUNEMYMUSIC_URL)} accessibilityRole="link" accessibilityLabel="Open TuneMyMusic in browser">
                    <Text style={styles.externalButtonText}>Open TuneMyMusic</Text><ExternalLink size={18} color={COLORS.text.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.fileButton} onPress={() => void chooseFile('other')} accessibilityRole="button" accessibilityLabel="Choose playlist file">
                    <FileText size={18} color={COLORS.background} /><Text style={styles.fileButtonText}>Choose playlist file</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity style={styles.howButton} onPress={() => setHowOpen((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded: howOpen }} accessibilityLabel="How does file import work?">
                  <Text style={styles.howTitle}>How does this work?</Text><ChevronDown size={19} color={COLORS.text.secondary} style={howOpen ? styles.chevronOpen : undefined} />
                </TouchableOpacity>
                {howOpen && <Text style={styles.howBody}>Vibe2X does not need your Spotify password. Use an external export service to download a CSV or TXT file. Vibe2X reads that file, searches for playable tracks, asks you to review uncertain matches, and saves a normal local playlist.</Text>}
              </View>
            )}

            {isWorking ? (
              <View style={styles.progressBlock} accessibilityLiveRegion="polite">
                <ActivityIndicator color={COLORS.accent.magenta} />
                <Text style={styles.progressTitle}>
                  {phase === 'picking' ? 'Choose a CSV or TXT playlist file…' : progress?.phase === 'matching'
                    ? `Matching ${progress.completed} / ${progress.total}…`
                    : 'Loading YouTube playlist…'}
                </Text>
                {progress?.phase === 'fetching' && progress.loaded > 0 && (
                  <Text style={styles.progressDetail}>
                    {progress.loaded}{progress.total ? ` / ${progress.total}` : ''} tracks
                  </Text>
                )}
                {progress?.phase === 'matching' && (
                  <Text style={styles.progressDetail}>
                    {progress.matched ?? 0} matched · {progress.needsReview ?? 0} need review · {progress.notFound ?? 0} not found · {progress.temporaryFailures ?? 0} temporary errors
                  </Text>
                )}
                <TouchableOpacity style={styles.cancelButton} onPress={cancelActive}>
                  <Text style={styles.cancelButtonText}>Cancel import</Text>
                </TouchableOpacity>
              </View>
            ) : sourcePlaylist && prepared ? (
              <View style={styles.previewBlock}>
                <Text style={styles.previewName}>{sourcePlaylist.name}</Text>
                <Text style={styles.previewMeta}>
                  {sourcePlaylist.source === 'file' ? (fileOrigin === 'spotify' ? 'Spotify export file' : 'File Import') : sourcePlaylist.source === 'spotify' ? 'Spotify' : 'YouTube'} ·{' '}
                  {sourcePlaylist.declaredTrackCount ?? sourcePlaylist.tracks.length} tracks
                </Text>
                {sourcePlaylist.source !== 'file' && <TouchableOpacity
                  style={styles.sourceLink}
                  onPress={openSourceUrl}
                >
                  {sourcePlaylist.source === 'spotify' ? (
                    <Image source={SPOTIFY_LOGO} style={styles.spotifyLogo} resizeMode="contain" />
                  ) : (
                    <ExternalLink color={COLORS.text.secondary} size={16} />
                  )}
                  <Text style={styles.sourceLinkText}>
                    {sourcePlaylist.source === 'spotify' ? 'OPEN SPOTIFY' : 'Open original in YouTube'}
                  </Text>
                </TouchableOpacity>}

                {sourcePlaylist.source !== 'youtube' && (
                  <View style={styles.summaryList}>
                    <Summary label="Found tracks" value={sourcePlaylist.tracks.length} />
                    <Summary label="Matched automatically" value={prepared.automaticallyMatched} />
                    <Summary label="Need review" value={prepared.needsReview} />
                    <Summary label="Couldn’t find" value={prepared.notFoundCount} />
                    <Summary label="Temporarily failed" value={prepared.temporaryFailureCount} />
                    {prepared.unavailableCount > 0 && <Summary label="Source items skipped" value={prepared.unavailableCount} />}
                    {prepared.duplicateCount > 0 && <Summary label="Duplicate matches skipped" value={prepared.duplicateCount} />}
                  </View>
                )}
                {(sourcePlaylist.unavailableCount > 0 || prepared.duplicateCount > 0) && (
                  <Text style={styles.notice}>
                    {sourcePlaylist.unavailableCount > 0
                      ? `${sourcePlaylist.unavailableCount} source item${sourcePlaylist.unavailableCount === 1 ? '' : 's'} could not be read and will be skipped. `
                      : ''}
                    {prepared.duplicateCount > 0
                      ? `${prepared.duplicateCount} duplicate item${prepared.duplicateCount === 1 ? '' : 's'} will be skipped to match Vibe2X playlist behavior.`
                      : ''}
                  </Text>
                )}

                {(collision?.sameSource || collision?.sameName) && (
                  <Text style={styles.notice}>
                    {collision.sameSource
                      ? 'This source was imported before. A separate copy will be created; the existing playlist will not change.'
                      : 'That playlist name already exists. A copy name has been suggested.'}
                  </Text>
                )}

                <Text style={styles.label}>Vibe2X playlist name</Text>
                <TextInput
                  style={[styles.nameInput, nameTaken && styles.inputError]}
                  value={playlistName}
                  onChangeText={setPlaylistName}
                  maxLength={60}
                  placeholder="Playlist name"
                  placeholderTextColor={COLORS.text.secondary}
                />
                {nameTaken && (
                  <Text style={styles.inlineError}>Choose another name; playlists are never overwritten.</Text>
                )}
                {resumed && (
                  <View style={styles.resumedRow}>
                    <Text style={styles.notice}>Resumed from where the last import stopped. Nothing has been saved yet.</Text>
                    <TouchableOpacity
                      onPress={() => {
                        void removeKey(DRAFT_KEY);
                        setResumed(false);
                        setSourcePlaylist(null);
                        setMatches([]);
                        setPhase('idle');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Discard the resumed import"
                    >
                      <Text style={styles.secondaryButtonText}>Start over</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {prepared.needsReview > 0 && (
                  <TouchableOpacity style={styles.secondaryButton} onPress={() => setPhase('review')}>
                    <Text style={styles.secondaryButtonText}>Review {prepared.needsReview} matches</Text>
                  </TouchableOpacity>
                )}
                {prepared.temporaryFailureCount > 0 && (
                  <TouchableOpacity style={styles.secondaryButton} onPress={() => void retryTemporary()} accessibilityRole="button">
                    <Text style={styles.secondaryButtonText}>Retry {prepared.temporaryFailureCount} temporary failures</Text>
                  </TouchableOpacity>
                )}
                {(notFoundItems.length > 0 || temporaryItems.length > 0) && (
                  <TouchableOpacity style={styles.secondaryButton} onPress={() => setPhase('review')} accessibilityRole="button">
                    <Text style={styles.secondaryButtonText}>
                      Find {notFoundItems.length + temporaryItems.length} missing track{notFoundItems.length + temporaryItems.length === 1 ? '' : 's'} myself
                    </Text>
                  </TouchableOpacity>
                )}
                {notFoundItems.length > 0 && (
                  <Text style={styles.notice}>
                    Couldn’t find: {notFoundItems.slice(0, 5).map((item) => item.source.title).join(' · ')}
                    {notFoundItems.length > 5 ? ` · and ${notFoundItems.length - 5} more` : ''}. These are not confirmed unavailable.
                  </Text>
                )}
                {temporaryItems.length > 0 && (
                  <Text style={styles.notice}>
                    {temporaryItems.length} track{temporaryItems.length === 1 ? '' : 's'} could not be checked right now. Retry before saving, or save the confirmed matches.
                  </Text>
                )}
                {!prepared.tracks.length && (
                  <Text style={styles.notice}>No playable Vibe2X matches were found. Try an export with clear track and artist names.</Text>
                )}
                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    (phase === 'saving' || !playlistName.trim() || nameTaken || !prepared.tracks.length) &&
                      styles.buttonDisabled,
                  ]}
                  onPress={save}
                  disabled={phase === 'saving' || !playlistName.trim() || nameTaken || !prepared.tracks.length}
                >
                  <Text style={styles.primaryButtonText}>
                    {phase === 'saving' ? 'Saving…' : prepared.needsReview > 0 ? `Save ${prepared.tracks.length} matched tracks` : collision?.sameSource ? 'Create copy' : sourcePlaylist.source === 'file' ? 'Finish Import' : 'Save playlist'}
                  </Text>
                </TouchableOpacity>
                {prepared.needsReview > 0 && prepared.tracks.length > 0 && (
                  <Text style={styles.notice}>Unreviewed tracks will be skipped. You can review them first or save the confirmed matches now.</Text>
                )}
              </View>
            ) : null}

            {error && <Text style={styles.error}>{error}</Text>}
          </View>
        )}
      </ScrollView>
      )}

      <LiquidSheet
        visible={Boolean(manualFor)}
        onClose={() => { setManualFor(null); setManualResults([]); }}
        artUri={null}
        accessibilityLabel="Find a track"
      >
        <Text style={styles.sheetTitle} numberOfLines={1}>
          Find “{manualFor?.source.title ?? ''}”
        </Text>
        <Text style={styles.sheetSubtitle} numberOfLines={1}>
          {manualFor?.source.artists.join(', ') || 'No artist in the file'}
        </Text>
        <View style={styles.manualSearchRow}>
          <TextInput
            style={styles.manualInput}
            value={manualQuery}
            onChangeText={setManualQuery}
            onSubmitEditing={() => void searchForMatch(manualQuery)}
            placeholder="Search Vibe2X"
            placeholderTextColor={COLORS.text.secondary}
            accessibilityLabel="Search for this track"
            returnKeyType="search"
          />
          <TouchableOpacity
            style={styles.manualSearchButton}
            onPress={() => void searchForMatch(manualQuery)}
            accessibilityRole="button"
            accessibilityLabel="Search"
          >
            <Text style={styles.manualSearchText}>Search</Text>
          </TouchableOpacity>
        </View>
        {manualBusy && <ActivityIndicator color={COLORS.text.secondary} style={{ marginTop: SIZES.md }} />}
        {!manualBusy && manualResults.length === 0 && (
          <Text style={styles.notice}>Nothing found for that search. Try fewer words, or the song title alone.</Text>
        )}
        <ScrollView style={{ maxHeight: 320 }}>
          {manualResults.map((result) => (
            <TouchableOpacity
              key={result.id}
              style={styles.manualResult}
              onPress={() => applyManual(result)}
              accessibilityRole="button"
              accessibilityLabel={`Use ${result.title} by ${result.artist.name}`}
            >
              <MusicArtwork uri={result.albumImageUrl} style={styles.manualArt} iconSize={16} label={result.title} />
              <View style={{ flex: 1 }}>
                <Text style={styles.manualResultTitle} numberOfLines={1}>{result.title}</Text>
                <Text style={styles.manualResultArtist} numberOfLines={1}>{result.artist.name}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </LiquidSheet>
    </KeyboardAvoidingView>
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  );
}

function ImportStep({ number, title, detail }: { number: string; title: string; detail: string }) {
  return (
    <View style={styles.step}>
      <View style={styles.stepNumber}><Text style={styles.stepNumberText}>{number}</Text></View>
      <View style={styles.stepCopy}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.stepDetail}>{detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  resumedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SIZES.sm },
  sheetTitle: { fontFamily: FONTS.bold, fontSize: 17, color: COLORS.text.primary },
  sheetSubtitle: { fontFamily: FONTS.regular, fontSize: 13, color: COLORS.text.secondary, marginBottom: SIZES.sm },
  // The field and the button share the row: the field takes what is left after
  // the button, never the space under it.
  manualSearchRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, marginTop: SIZES.sm, width: '100%' },
  // A visible edge: without it the field and the sheet are the same colour, and
  // the clipped end of a long query reads as text running under the button.
  manualInput: { flex: 1, flexShrink: 1, minWidth: 0, minHeight: 46, borderRadius: 12, paddingHorizontal: SIZES.md, backgroundColor: THEME.surface.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder, color: COLORS.text.primary, fontFamily: FONTS.regular, fontSize: 14 },
  manualSearchButton: { minHeight: 46, paddingHorizontal: SIZES.md, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.text.primary, flexShrink: 0 },
  manualSearchText: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.inverse },
  manualResult: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, minHeight: 56 },
  manualArt: { width: 40, height: 40, borderRadius: 8 },
  manualResultTitle: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  manualResultArtist: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.text.secondary },
  container: { flex: 1, backgroundColor: COLORS.background },
  topBar: {
    minHeight: 64,
    paddingHorizontal: SIZES.sm,
    paddingBottom: SIZES.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.hairline,
  },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { fontFamily: FONTS.medium, fontSize: 18, color: COLORS.text.primary },
  content: { padding: SIZES.lg },
  centeredContent: { alignSelf: 'center' },
  title: { fontFamily: FONTS.bold, fontSize: 28, color: COLORS.text.primary, marginBottom: SIZES.sm },
  body: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 22, color: COLORS.text.secondary, marginBottom: SIZES.xl },
  label: { fontFamily: FONTS.medium, fontSize: 13, color: COLORS.text.secondary, marginBottom: SIZES.sm },
  inputWrap: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.sm,
    paddingHorizontal: SIZES.md,
    borderRadius: SIZES.radius.md,
    backgroundColor: COLORS.surfaceRaised,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  input: { flex: 1, minHeight: 50, color: COLORS.text.primary, fontFamily: FONTS.regular, fontSize: 15 },
  inputError: { borderColor: COLORS.accent.red },
  detectedRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: SIZES.sm, marginBottom: SIZES.lg },
  detectedLabel: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 13 },
  detectedValue: { color: COLORS.text.primary, fontFamily: FONTS.medium, fontSize: 13 },
  invalidText: { color: COLORS.accent.red },
  notice: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, marginBottom: SIZES.md },
  progressBlock: { alignItems: 'center', paddingVertical: SIZES.xxl },
  progressTitle: { color: COLORS.text.primary, fontFamily: FONTS.medium, fontSize: 16, marginTop: SIZES.md },
  progressDetail: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 13, marginTop: SIZES.xs },
  cancelButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: SIZES.md, marginTop: SIZES.lg },
  cancelButtonText: { color: COLORS.accent.red, fontFamily: FONTS.medium, fontSize: 14 },
  previewBlock: { marginTop: SIZES.sm },
  previewName: { color: COLORS.text.primary, fontFamily: FONTS.bold, fontSize: 22, marginBottom: SIZES.xs },
  previewMeta: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 14, marginBottom: SIZES.sm },
  sourceLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, marginBottom: SIZES.md },
  sourceLinkText: { color: COLORS.text.secondary, fontFamily: FONTS.medium, fontSize: 14 },
  spotifyLogo: { width: 88, height: 24 },
  signInDivider: { marginTop: SIZES.md, marginBottom: SIZES.sm },
  summaryList: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.hairline, marginBottom: SIZES.lg },
  summaryRow: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.hairline },
  summaryLabel: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 14 },
  summaryValue: { color: COLORS.text.primary, fontFamily: FONTS.medium, fontSize: 14 },
  nameInput: { minHeight: 52, paddingHorizontal: SIZES.md, borderRadius: SIZES.radius.md, backgroundColor: COLORS.surfaceRaised, borderWidth: 1, borderColor: COLORS.glassBorder, color: COLORS.text.primary, fontFamily: FONTS.regular, fontSize: 15, marginBottom: SIZES.sm },
  inlineError: { color: COLORS.accent.red, fontFamily: FONTS.regular, fontSize: 12, marginBottom: SIZES.sm },
  primaryButton: { minHeight: 52, borderRadius: SIZES.radius.pill, backgroundColor: COLORS.text.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SIZES.lg, marginTop: SIZES.md },
  reviewProgress: {
    color: COLORS.text.secondary,
    fontFamily: FONTS.regular,
    fontSize: 13,
    marginTop: SIZES.xs,
    marginBottom: SIZES.sm,
  },
  primaryButtonText: { color: COLORS.background, fontFamily: FONTS.medium, fontSize: 15 },
  secondaryButton: { minHeight: 52, borderRadius: SIZES.radius.pill, borderWidth: 1, borderColor: COLORS.glassBorder, backgroundColor: COLORS.surfaceRaised, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SIZES.lg, marginTop: SIZES.md },
  secondaryButtonText: { color: COLORS.text.primary, fontFamily: FONTS.medium, fontSize: 15 },
  textButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: SIZES.sm },
  textButtonLabel: { color: COLORS.text.secondary, fontFamily: FONTS.medium, fontSize: 14 },
  buttonDisabled: { opacity: 0.38 },
  error: { color: COLORS.accent.red, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, marginTop: SIZES.md },
  reviewItem: { paddingVertical: SIZES.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.hairline },
  reviewSourceTitle: { color: COLORS.text.primary, fontFamily: FONTS.medium, fontSize: 16 },
  reviewSourceArtist: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 13, marginTop: 2 },
  confidence: { color: COLORS.accent.magenta, fontFamily: FONTS.medium, fontSize: 11, marginTop: SIZES.sm, marginBottom: SIZES.sm },
  alternative: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SIZES.md, marginBottom: SIZES.sm, borderRadius: SIZES.radius.md, backgroundColor: COLORS.surfaceRaised, borderWidth: 1, borderColor: COLORS.glassBorder },
  alternativeSelected: { borderColor: COLORS.accent.magenta, backgroundColor: COLORS.accent.magentaGlow },
  alternativeText: { flex: 1, marginRight: SIZES.sm },
  alternativeTitle: { color: COLORS.text.primary, fontFamily: FONTS.medium, fontSize: 14 },
  alternativeArtist: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 12, marginTop: 2 },
  alternativeMeta: { color: COLORS.text.muted, fontFamily: FONTS.regular, fontSize: 11, marginTop: 2 },
  reviewMissing: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 12, marginTop: SIZES.sm, marginBottom: SIZES.sm },
  skipButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  skipButtonText: { color: COLORS.text.secondary, fontFamily: FONTS.medium, fontSize: 13 },
  successBlock: { alignItems: 'stretch', paddingTop: SIZES.xl },
  successIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLORS.text.primary, alignItems: 'center', justifyContent: 'center', marginBottom: SIZES.lg },
  methods: { gap: SIZES.md },
  methodCard: { backgroundColor: COLORS.surfaceRaised, borderRadius: SIZES.radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder, padding: SIZES.md },
  youtubeCard: { backgroundColor: THEME.background.elevated },
  spotifyCard: { backgroundColor: THEME.background.elevated },
  otherCard: { backgroundColor: COLORS.surfaceRaised },
  methodHeading: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, marginBottom: SIZES.md },
  methodHeadingText: { flex: 1 },
  methodTitle: { fontFamily: FONTS.bold, fontSize: 17, color: COLORS.text.primary },
  methodKind: { fontFamily: FONTS.medium, fontSize: 12, color: COLORS.text.secondary, marginTop: 2 },
  methodBody: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: COLORS.text.secondary, marginBottom: SIZES.md },
  youtubeMark: { width: 42, height: 32, borderRadius: 9, backgroundColor: THEME.surface.selected, alignItems: 'center', justifyContent: 'center' },
  spotifyBrand: { width: 76, height: 26, marginRight: 2 },
  otherMark: { width: 42, height: 42, borderRadius: SIZES.radius.sm, backgroundColor: COLORS.surfaceLight, alignItems: 'center', justifyContent: 'center' },
  linkState: { fontFamily: FONTS.medium, fontSize: 13, color: COLORS.text.primary, marginTop: SIZES.sm },
  methodPrimary: { minHeight: 52, marginTop: SIZES.md, borderRadius: SIZES.radius.pill, backgroundColor: COLORS.text.primary, justifyContent: 'center', alignItems: 'center', paddingHorizontal: SIZES.md },
  methodPrimaryText: { fontFamily: FONTS.medium, fontSize: 15, color: COLORS.background },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: SIZES.sm, marginBottom: SIZES.sm },
  stepNumber: { width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.surfaceLight, alignItems: 'center', justifyContent: 'center' },
  stepNumberText: { fontFamily: FONTS.bold, fontSize: 12, color: COLORS.text.primary },
  stepCopy: { flex: 1 },
  stepTitle: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  stepDetail: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: COLORS.text.secondary, marginTop: 2 },
  externalNote: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: COLORS.text.secondary, marginTop: SIZES.sm },
  externalButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SIZES.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder, borderRadius: SIZES.radius.pill, marginTop: SIZES.md, paddingHorizontal: SIZES.sm },
  externalButtonText: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  fileButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SIZES.sm, borderRadius: SIZES.radius.pill, backgroundColor: COLORS.text.primary, marginTop: SIZES.sm, paddingHorizontal: SIZES.sm },
  fileButtonText: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.background },
  howButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SIZES.sm },
  howTitle: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  howBody: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: COLORS.text.secondary, paddingHorizontal: SIZES.sm, marginBottom: SIZES.md },
  mappingBlock: { padding: SIZES.md, marginBottom: SIZES.lg, backgroundColor: COLORS.surfaceRaised, borderRadius: SIZES.radius.md },
  mappingSample: { color: COLORS.text.secondary, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 20, marginBottom: SIZES.md },
  mappingChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.sm, marginBottom: SIZES.md },
  mappingChoice: { minHeight: 48, paddingHorizontal: SIZES.md, justifyContent: 'center', borderWidth: 1, borderColor: COLORS.glassBorder, borderRadius: SIZES.radius.md },
  mappingSelected: { borderColor: COLORS.accent.magenta, backgroundColor: COLORS.accent.magentaGlow },
  mappingChoiceText: { color: COLORS.text.primary, fontFamily: FONTS.medium, fontSize: 14 },
});
