import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ArrowDownToLine, Check, RefreshCw } from 'lucide-react-native';
import { PressableScale } from '../liquid/PressableScale';
import { FONTS, SIZES, THEME, TYPE } from '../../constants/theme';
import { useTheme } from '../../theme/ThemeProvider';
import { SpotifyAuthService } from '../../features/playlistImport/spotifyAuth';
import { SpotifyAccount, spotifyLibraryReader } from '../../features/playlistImport/spotifyLibrary';
import {
  LibraryImportCheckpoint,
  LibraryImportProgress,
  libraryImportRunner,
} from '../../features/playlistImport/libraryImport';
import { libraryImportPorts } from '../../features/playlistImport/libraryRuntime';
import { ImportGate, importGate } from '../../features/playlistImport/importGate';

type Phase = 'idle' | 'connecting' | 'listing' | 'importing' | 'done';

/**
 * The real Spotify import: connect once, read the whole library, and add what
 * the matching engine is confident about. Every state says something true: no
 * client ID names the setting, a free account says Premium is required, and a
 * dropped run offers to resume where it stopped.
 */
export function SpotifyLibraryCard() {
  const theme = useTheme();
  const configured = SpotifyAuthService.isConfigured();
  const [account, setAccount] = useState<SpotifyAccount | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<LibraryImportProgress | null>(null);
  const [resumable, setResumable] = useState<LibraryImportCheckpoint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const gate: ImportGate = importGate(configured, account);

  useEffect(() => () => abort.current?.abort(), []);

  const connect = useCallback(async () => {
    setError(null);
    setPhase('connecting');
    try {
      await SpotifyAuthService.authorize();
      const controller = new AbortController();
      abort.current = controller;
      const me = await spotifyLibraryReader.account(controller.signal);
      setAccount(me);
      const checkpoint = await libraryImportRunner.resume(libraryImportPorts(me.id));
      setResumable(checkpoint);
      setPhase('idle');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Spotify could not connect.');
      setPhase('idle');
    }
  }, []);

  const run = useCallback(async () => {
    if (!account) return;
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      setPhase('listing');
      const ports = libraryImportPorts(account.id);
      await libraryImportRunner.run(ports, controller.signal, (next) => {
        setProgress(next);
        setPhase(next.phase === 'done' ? 'done' : 'importing');
      });
      setResumable(null);
      setPhase('done');
    } catch (e) {
      const cancelled = e instanceof Error && e.name === 'AbortError';
      setError(cancelled ? 'Import stopped. Your library keeps what was already added.' : e instanceof Error ? e.message : 'Import failed.');
      setPhase('idle');
      const checkpoint = await libraryImportRunner.resume(libraryImportPorts(account.id));
      setResumable(checkpoint);
    }
  }, [account]);

  const busy = phase === 'connecting' || phase === 'listing' || phase === 'importing';
  const percent = progress && progress.total > 0 ? Math.min(100, Math.round((progress.loaded / progress.total) * 100)) : 0;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>{gate.title}</Text>
          <Text style={styles.detail}>{gate.detail}</Text>
        </View>
        {gate.state === 'ready' && <Check size={18} color={theme.accent} />}
      </View>

      {gate.state === 'connecting' && (
        <PressableScale contentStyle={styles.button} onPress={() => void connect()} accessibilityRole="button"
          accessibilityLabel="Connect Spotify">
          <Text style={styles.buttonLabel}>Connect Spotify</Text>
        </PressableScale>
      )}

      {gate.state === 'ready' && (
        <>
          {progress && (
            <View style={styles.progressBlock}>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${percent}%`, backgroundColor: theme.accent }]} />
              </View>
              <Text style={styles.progressText}>
                {phase === 'done'
                  ? `${progress.added} added${progress.needsReview ? `, ${progress.needsReview} to review` : ''}${progress.skipped ? `, ${progress.skipped} already had` : ''}`
                  : `${progress.currentName ?? 'Reading your library'} · ${progress.added} added · ${progress.collectionsDone}/${progress.collectionsTotal} collections`}
              </Text>
            </View>
          )}
          <PressableScale contentStyle={styles.button} onPress={() => void run()} accessibilityRole="button"
            accessibilityLabel={resumable ? 'Resume Spotify import' : 'Import my Spotify library'}>
            {busy ? (
              <ActivityIndicator color={THEME.accent.chipText} />
            ) : (
              <>
                {resumable ? <RefreshCw size={16} color={THEME.accent.chipText} /> : <ArrowDownToLine size={16} color={THEME.accent.chipText} />}
                <Text style={styles.buttonLabel}>
                  {resumable ? `Resume import (${resumable.added} added)` : 'Import my Spotify library'}
                </Text>
              </>
            )}
          </PressableScale>
        </>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}
      {gate.state === 'not-premium' && (
        <Text style={styles.footnote}>Export route: use the steps below, they work on any account.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.background.elevated,
    borderRadius: SIZES.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
    padding: SIZES.md,
    gap: SIZES.sm,
  },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SIZES.sm },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { ...TYPE.body, fontFamily: FONTS.medium, color: THEME.text.primary, fontSize: 15 },
  detail: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.secondary, marginTop: 4 },
  button: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SIZES.sm,
    borderRadius: SIZES.radius.md,
    backgroundColor: THEME.accent.chipFill,
    paddingHorizontal: SIZES.md,
  },
  buttonLabel: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.accent.chipText },
  progressBlock: { gap: 6 },
  track: { height: 4, borderRadius: 2, backgroundColor: THEME.surface.interactive, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: THEME.accent.action },
  progressText: { fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary },
  error: { fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.primary },
  footnote: { fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary },
});
