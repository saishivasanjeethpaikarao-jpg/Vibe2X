import React, { useCallback, useState, useSyncExternalStore } from 'react';
import { LastPlaybackProblem } from '../components/settings/LastPlaybackProblem';
import { LastEndOfSong } from '../components/settings/LastEndOfSong';
import { LastQueueFill } from '../components/settings/LastQueueFill';
import { LastSaveError } from '../components/settings/LastSaveError';
import { LastTintSample } from '../components/settings/LastTintSample';
import { MediaCardDiagnostics } from '../components/settings/MediaCardDiagnostics';
import { LastTransportPress } from '../components/settings/LastTransportPress';
import { canUseNativeMediaCard, getNativeCardFailure } from '../playback/nativeMediaCard';
import { hasNativePlayer } from '../playback/nativePlayer';
import { PermissionsSection } from '../components/settings/PermissionsSection';
import { useTheme } from '../theme/ThemeProvider';
import { VIBE_ACCENTS } from '../constants/vibeAccent';

import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import {
  Keyboard,
  ScrollView,
  Switch,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import { COLORS, SIZES, FONTS, THEME } from '../constants/theme';
import { Gender } from '../services/LibraryService';
import { useLibrary } from '../hooks/useLibrary';
import { usePlayer } from '../hooks/usePlayer';
import { ArtworkPageBackground } from '../components/player/ArtworkPageBackground';
import { LibraryService } from '../services/LibraryService';
import { getRecommendationQA, recommendationQAEnabled, subscribeRecommendationQA } from '../playback/recommendationQA';
import { checkForUpdate, currentBuild, requestUpdateCheck } from '../features/appUpdate/updateService';
import { buildLabel, describeCurrentBuild } from '../features/appUpdate/updateState';
import { DEFAULT_UPDATE_MANIFEST_URL } from '../features/appUpdate/versionManifest';
import { persistAvatar, removeAvatarFile } from '../features/profile/avatar';
import { ProfileAvatar } from '../components/common/ProfileAvatar';
import { useSnackbar } from '../components/common/SnackbarContext';

const GENDERS: { value: Gender; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'unspecified', label: 'Prefer not to say' },
];

/** Product settings. Detailed attribution lives one tap away in Legal & Credits. */
const switchLook = (control: string) => ({
  trackColor: { false: THEME.surface.selected, true: control },
  thumbColor: THEME.text.primary,
  ios_backgroundColor: THEME.surface.selected,
  ...({ activeThumbColor: THEME.text.primary } as Record<string, unknown>),
});

const ACCENT_LABELS: { id: keyof typeof VIBE_ACCENTS; name: string }[] = [
  { id: 'acid', name: 'Acid' },
  { id: 'violet', name: 'Violet' },
  { id: 'amber', name: 'Amber' },
  { id: 'crimson', name: 'Crimson' },
];

/** A short, human-readable reason from whatever was thrown. */
function describe(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

export default function SettingsScreen() {
  const theme = useTheme();
  const { show } = useSnackbar();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { profile, saveProfile, history, playlists, liked, settings, updateSettings } = useLibrary();
  const { currentTrack } = usePlayer();

  const [name, setName] = useState(profile.name);
  const [updateUrl, setUpdateUrl] = useState(settings.updateManifestUrl);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const build = currentBuild();

  const commitUpdateUrl = async () => {
    const trimmed = updateUrl.trim();
    if (trimmed !== settings.updateManifestUrl) await LibraryService.saveUpdateSettings({ updateManifestUrl: trimmed, updateLastCheckedAt: 0 });
    Keyboard.dismiss();
  };

  const runUpdateCheck = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateStatus(null);
    await commitUpdateUrl();
    const result = await checkForUpdate(updateUrl);
    // Builds share a version name and only move by build number, so the build
    // number is what "newer" and the message both mean.
    // Never print a question mark where a build number belongs: a build that
    // cannot report its number is named by version instead.
    const mine = describeCurrentBuild(build);
    const offered = result.status === 'available' || result.status === 'current' ? result.manifest : null;
    const theirs = offered && typeof offered.buildNumber === 'number' ? `build ${offered.buildNumber}` : offered ? `version ${offered.version}` : 'a newer build';
    setUpdateStatus(
      result.status === 'available'
        ? `${theirs.charAt(0).toUpperCase()}${theirs.slice(1)} is available. You are on ${mine}.`
        : result.status === 'current' ? `You are on the newest build: ${mine}.`
          : result.status === 'disabled' ? 'No update address is set for this build.'
            : result.reason,
    );
    setCheckingUpdate(false);
    // A manual check asks the gate to offer it, whatever was skipped before.
    if (result.status === 'available') requestUpdateCheck();
  };
  const recommendationQA = useSyncExternalStore(subscribeRecommendationQA, getRecommendationQA);

  const handleExport = async () => {
    try {
      const data = LibraryService.getBackup();
      const uri = FileSystem.documentDirectory + 'vibe2x_backup.json';
      await FileSystem.writeAsStringAsync(uri, data);
      await Sharing.shareAsync(uri, { mimeType: 'application/json' });
    } catch (e) {
      // A tap that does nothing is worse than a tap that fails out loud.
      const reason = e instanceof Error && e.message ? e.message : 'Storage or sharing is unavailable.';
      show(`Could not export the backup. ${reason}`);
    }
  };

  const commitName = useCallback(() => {
    const trimmed = name.trim();
    if (trimmed !== profile.name) saveProfile({ name: trimmed });
    Keyboard.dismiss();
  }, [name, profile.name, saveProfile]);

  /**
   * Picks a picture from the gallery and keeps a copy that survives a restart.
   *
   * No permission is requested: the gallery picker is the system photo picker,
   * which needs none, and this app asks for no camera or microphone access at
   * all. Asking here would be refused on Android 13+ for a permission the
   * manifest deliberately does not declare.
   */
  const chooseAvatar = useCallback(async () => {
    const open = (allowEditing: boolean) => ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: allowEditing,
      aspect: [1, 1] as [number, number],
      quality: 0.8,
    });

    let picked: string | null = null;
    try {
      // Cropping is a separate Android intent that some builds refuse; the
      // picker itself is the part that matters, so retry without it.
      const result = await open(true).catch(() => open(false));
      picked = result.canceled ? null : result.assets?.[0]?.uri ?? null;
    } catch (error) {
      show(`Could not open the photo picker. ${describe(error)}`);
      return;
    }
    if (!picked) return;

    const saved = await persistAvatar(picked);
    if (!saved.ok) {
      // Keep it for this session so the photo still shows, and say what failed.
      saveProfile({ avatarUri: picked });
      show(saved.step === 'copy'
        ? `Could not save the photo to the app. ${describe(saved.detail)}`
        : `The saved photo could not be read back. ${describe(saved.detail)}`);
      return;
    }
    saveProfile({ avatarUri: saved.uri });
    show('Profile photo saved');
  }, [saveProfile, show]);

  const clearAvatar = useCallback(async () => {
    await removeAvatarFile();
    saveProfile({ avatarUri: '' });
    show('Profile photo removed');
  }, [saveProfile, show]);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + SIZES.sm }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <ChevronLeft color={COLORS.text.primary} size={26} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + SIZES.xxl }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ---- Profile ---- */}
        <Text style={styles.sectionLabel}>PROFILE</Text>

        <View style={styles.card}>
          <View style={styles.avatarRow}>
            <TouchableOpacity
              onPress={() => { void chooseAvatar(); }}
              accessibilityRole="button"
              accessibilityLabel={profile.avatarUri ? 'Change profile photo' : 'Add profile photo'}
            >
              <ProfileAvatar uri={profile.avatarUri} size={56} accent={theme.accent} />
            </TouchableOpacity>
            <View style={styles.avatarText}>
              <Text style={styles.avatarName} numberOfLines={1}>
                {profile.name || 'No name set'}
              </Text>
              <Text style={styles.avatarMeta}>
                {GENDERS.find((g) => g.value === profile.gender)?.label}
              </Text>
              <View style={styles.avatarActions}>
                <TouchableOpacity onPress={() => { void chooseAvatar(); }} accessibilityRole="button" accessibilityLabel={profile.avatarUri ? 'Change profile photo' : 'Add profile photo'}>
                  <Text style={[styles.avatarAction, { color: theme.accent }]}>{profile.avatarUri ? 'Change photo' : 'Add photo'}</Text>
                </TouchableOpacity>
                {!!profile.avatarUri && (
                  <TouchableOpacity onPress={() => { void clearAvatar(); }} accessibilityRole="button" accessibilityLabel="Remove profile photo">
                    <Text style={styles.avatarAction}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          <Text style={styles.fieldLabel}>NAME</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            onBlur={commitName}
            onSubmitEditing={commitName}
            placeholder="Your name"
            placeholderTextColor={COLORS.text.secondary}
            returnKeyType="done"
            maxLength={40}
          />

          <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>GENDER</Text>
          <View style={styles.pillRow}>
            {GENDERS.map((option) => {
              const active = profile.gender === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  style={[styles.pill, active && styles.pillActive]}
                  activeOpacity={0.8}
                  onPress={() => saveProfile({ gender: option.value })}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* ---- Library stats ---- */}
        <Text style={styles.sectionLabel}>YOUR LIBRARY</Text>
        <View style={styles.card}>
          <View style={styles.statsRow}>
            <Stat value={liked.length} label="Liked" />
            <Stat value={playlists.length} label="Playlists" />
            <Stat value={history.length} label="Listens" />
          </View>
        </View>

        {/* ---- Appearance ---- */}
        <Text style={styles.sectionLabel}>APPEARANCE</Text>
        <View style={styles.card}>
          <View style={[styles.infoRow, styles.appearanceRow]}>
            <Text style={styles.rowValue}>Accent colour</Text>
            <View style={styles.accentGrid}>
              {ACCENT_LABELS.map((accent) => {
                const selected = (settings.accentName ?? 'acid') === accent.id;
                return (
                  <TouchableOpacity
                    key={accent.id}
                    style={styles.accentCell}
                    onPress={() => updateSettings({ accentName: accent.id })}
                    accessibilityRole="button"
                    accessibilityLabel={`Accent ${accent.name}`}
                    accessibilityState={{ selected }}
                  >
                    <View style={[styles.accentSwatch, { backgroundColor: VIBE_ACCENTS[accent.id] }, selected && styles.accentSwatchSelected]}>
                      {selected && <View style={styles.accentTick} />}
                    </View>
                    <Text style={[styles.accentName, selected && styles.accentNameSelected]}>{accent.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <View style={styles.infoRow}>
            <View style={styles.smartContinueText}>
              <Text style={styles.rowValue}>AMOLED black</Text>
              <Text style={styles.infoDescription}>Pure black ground, for OLED screens</Text>
            </View>
            <Switch
              {...switchLook(theme.control)}
              value={settings.amoledBlack === true}
              onValueChange={(value) => updateSettings({ amoledBlack: value })}
              accessibilityLabel="AMOLED black"
            />
          </View>
          <View style={styles.infoRow}>
            <View style={styles.smartContinueText}>
              <Text style={styles.rowValue}>Dynamic colour</Text>
              <Text style={styles.infoDescription}>Take the accent from the cover art</Text>
            </View>
            <Switch
              {...switchLook(theme.control)}
              value={settings.dynamicColour === true}
              onValueChange={(value) => updateSettings({ dynamicColour: value })}
              accessibilityLabel="Dynamic colour"
            />
          </View>
        </View>

        {/* ---- Playback ---- */}
        <Text style={styles.sectionLabel}>PERMISSIONS</Text>
        <PermissionsSection />

        <Text style={styles.sectionLabel}>PLAYBACK</Text>
        <View style={styles.card}>
          <NavigationRow label="Music Preferences" onPress={() => navigation.navigate('MusicPreferences' as never)} />
          <NavigationRow label="Downloads & Storage" onPress={() => navigation.navigate('DownloadsStorage' as never)} />
          <View style={[styles.infoRow, styles.smartContinueRow]}>
            <View style={styles.smartContinueText}>
              <Text style={styles.rowValue}>Smart Continue</Text>
              <Text style={styles.infoDescription}>Prepare related tracks while music plays, after your Up Next songs</Text>
            </View>
            <Switch
              {...switchLook(theme.control)}
              value={settings.autoplayRelated}
              onValueChange={(value) => updateSettings({ autoplayRelated: value })}
              accessibilityLabel="Smart Continue"
              accessibilityHint="Adds related songs after your manual Up Next and playlist tracks"
            />
          </View>
          <View style={[styles.infoRow, styles.smartContinueRow]}>
            <View style={styles.smartContinueText}>
              <Text style={styles.rowValue}>AI-assisted suggestions</Text>
              <Text style={styles.infoDescription}>Optional. Sends limited music context to Vibe2X's recommendation service when configured; otherwise uses on-device ranking.</Text>
              {!process.env.EXPO_PUBLIC_RECOMMENDATION_ENDPOINT && <Text style={styles.infoDescription}>Not configured in this build.</Text>}
            </View>
            <Switch value={settings.aiRecommendationsEnabled} onValueChange={(value) => updateSettings({ aiRecommendationsEnabled: value })}
              {...switchLook(theme.control)}
              accessibilityLabel="AI-assisted suggestions" disabled={!process.env.EXPO_PUBLIC_RECOMMENDATION_ENDPOINT} />
          </View>
          <View style={[styles.infoRow, styles.smartContinueRow]}>
            <View style={styles.smartContinueText}>
              <Text style={styles.rowValue}>Native media card</Text>
              <Text style={styles.infoDescription}>
                The lock screen and notification card built by Vibe2X itself, instead of the one the audio library draws. Off is the previous card. If anything about the new one looks wrong, turn this back off.
              </Text>
              {!canUseNativeMediaCard() && <Text style={styles.infoDescription}>Not included in this build.</Text>}
              {settings.nativePlayback && (
                <Text style={styles.infoDescription}>
                  On while the app's own player is on: it is the lock screen for that player. Turn the player off to go back to the old card.
                </Text>
              )}
              {!!getNativeCardFailure() && (
                <Text style={styles.infoDescription}>
                  Turned off automatically: {getNativeCardFailure()}
                </Text>
              )}
            </View>
            <Switch
              {...switchLook(theme.control)}
              value={settings.nativeMediaCard || settings.nativePlayback}
              onValueChange={(value) => updateSettings({ nativeMediaCard: value })}
              disabled={!canUseNativeMediaCard() || settings.nativePlayback}
              accessibilityLabel="Native media card"
              accessibilityHint="Uses Vibe2X's own media card. Turn off to return to the previous one."
            />
          </View>
          <View style={[styles.infoRow, styles.smartContinueRow]}>
            <View style={styles.smartContinueText}>
              <Text style={styles.rowValue}>Native player</Text>
              <Text style={styles.infoDescription}>
                Plays through Vibe2X's own player instead of the audio library's. It exists so the next song can start while the app is in the background. Off is the previous player, exactly as it was.
              </Text>
              {!hasNativePlayer() && <Text style={styles.infoDescription}>Not included in this build.</Text>}
            </View>
            <Switch
              {...switchLook(theme.control)}
              value={settings.nativePlayback}
              onValueChange={(value) => updateSettings({ nativePlayback: value })}
              disabled={!hasNativePlayer()}
              accessibilityLabel="Native player"
              accessibilityHint="Plays through Vibe2X's own player. Turn off to return to the previous one."
            />
          </View>
          {recommendationQAEnabled && <View style={styles.infoRow}>
            <View style={styles.smartContinueText}>
              <Text style={styles.rowValue}>Recommendation QA</Text>
              <Text style={styles.infoDescription}>
                {!recommendationQA ? 'Play a song to see ranking diagnostics.'
                  : `AI ${recommendationQA.aiOrderingApplied ? 'applied' : 'fallback'}${recommendationQA.fallbackReason ? ` (${recommendationQA.fallbackReason})` : ''} · ${recommendationQA.filteredCandidateCount}/${recommendationQA.candidateCount} candidates · ${recommendationQA.aiLatencyMs ?? '—'} ms`}
              </Text>
              {recommendationQA?.selected.map((entry) => <Text key={entry.trackId} style={styles.infoDescription}>
                {entry.title} · {entry.sourceCandidateType.join(', ')} · {entry.language} · {entry.reasons.join('; ')}
              </Text>)}
            </View>
          </View>}
        </View>

        {/* ---- Data ---- */}
        <Text style={styles.sectionLabel}>DATA</Text>
        <View style={styles.card}>
          <LinkRow label="Export backup" onPress={handleExport} />
        </View>

        <Text style={styles.sectionLabel}>PRIVACY</Text>
        <View style={styles.card}>
          <Text style={styles.infoDescription}>
            Your library, listening history, and preferences are stored on this device. No Vibe2X account is required. If you enable AI-assisted suggestions, limited song, session, and taste metadata may be sent to the Vibe2X recommendation service and its configured hosted AI provider. No name, email, or device identifier is sent.
          </Text>
        </View>

        <Text style={styles.sectionLabel}>APP UPDATES</Text>
        <View style={styles.card}>
          <Text style={styles.fieldLabel}>VERSION MANIFEST URL</Text>
          <TextInput
            style={styles.input}
            value={updateUrl}
            onChangeText={setUpdateUrl}
            onBlur={commitUpdateUrl}
            onSubmitEditing={commitUpdateUrl}
            placeholder={DEFAULT_UPDATE_MANIFEST_URL}
            placeholderTextColor={COLORS.text.secondary}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
          />
          <Text style={styles.updateHint}>A small JSON file with version, notes and an https download link. Leave it empty to use the address built into the app; anything that is not a usable https address is ignored in favour of that one.</Text>
          <View style={styles.updateRow}>
            <View style={styles.updateRowCopy}>
              <Text style={styles.updateRowLabel}>Check automatically</Text>
              <Text style={styles.updateHint}>On launch, and every few hours after that.</Text>
            </View>
            <Switch
              value={settings.updateChecksEnabled !== false}
              onValueChange={(value) => void LibraryService.saveUpdateSettings({ updateChecksEnabled: value })}
              accessibilityLabel="Check for updates automatically"
              {...switchLook(theme.control)}
            />
          </View>
          <TouchableOpacity style={styles.updateCheck} onPress={runUpdateCheck} accessibilityRole="button" accessibilityLabel="Check for updates" disabled={checkingUpdate}>
            <Text style={styles.updateCheckText}>{checkingUpdate ? 'Checking…' : `Check for updates · ${buildLabel(build.buildNumber)}`}</Text>
          </TouchableOpacity>
          {!!updateStatus && <Text style={styles.updateStatus} accessibilityLiveRegion="polite">{updateStatus}</Text>}
        </View>

        <Text style={styles.sectionLabel}>PLAYBACK</Text>
        <MediaCardDiagnostics />
        <LastTransportPress />
        <LastPlaybackProblem />
        <LastEndOfSong />
        <LastQueueFill />
        <LastSaveError />
        <LastTintSample />

        <Text style={styles.sectionLabel}>ABOUT</Text>
        <View style={styles.card}>
          <NavigationRow label="About Vibe2X" onPress={() => navigation.navigate('AboutVibe2X' as never)} />
        </View>

      </ScrollView>
    </View>
  );
}

const Stat: React.FC<{ value: number; label: string }> = ({ value, label }) => (
  <View style={styles.stat}>
    <Text style={styles.statValue}>{value}</Text>
    <Text style={styles.statLabel}>{label}</Text>
  </View>
);

const Row: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Text style={styles.rowValue}>{value}</Text>
  </View>
);

const LinkRow: React.FC<{ label: string; onPress: () => void }> = ({ label, onPress }) => (
  <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={onPress}>
    <Text style={styles.rowLink}>{label}</Text>
    <ExternalLink color={COLORS.text.secondary} size={16} />
  </TouchableOpacity>
);

const NavigationRow: React.FC<{ label: string; onPress: () => void }> = ({ label, onPress }) => (
  <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={onPress} accessibilityRole="button">
    <Text style={styles.rowLink}>{label}</Text>
    <ChevronRight color={COLORS.text.secondary} size={19} />
  </TouchableOpacity>
);

const Divider = () => <View style={styles.divider} />;

const styles = StyleSheet.create({
  appearanceRow: { flexDirection: 'column', alignItems: 'stretch', gap: SIZES.sm, paddingVertical: SIZES.md },
  accentGrid: { flexDirection: 'row', gap: SIZES.sm, flexWrap: 'wrap' },
  accentCell: { alignItems: 'center', gap: 6, width: 58 },
  accentSwatch: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass,
  },
  accentSwatchSelected: { borderWidth: 2, borderColor: THEME.text.primary },
  accentTick: { width: 10, height: 10, borderRadius: 5, backgroundColor: THEME.text.inverse },
  accentName: { fontFamily: FONTS.regular, fontSize: 11, color: COLORS.text.secondary },
  accentNameSelected: { color: COLORS.text.primary, fontFamily: FONTS.medium },
  updateHint: { marginTop: SIZES.sm, fontFamily: FONTS.regular, fontSize: 12, lineHeight: 17, color: COLORS.text.secondary },
  updateCheck: { marginTop: SIZES.md, minHeight: 48, borderRadius: SIZES.radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder, alignItems: 'center', justifyContent: 'center' },
  updateCheckText: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  updateRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.md, marginTop: SIZES.sm },
  updateRowCopy: { flex: 1 },
  updateRowLabel: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  updateStatus: { marginTop: SIZES.sm, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, color: COLORS.text.secondary },
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.sm,
    paddingHorizontal: SIZES.md,
    paddingBottom: SIZES.md,
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 26,
    color: COLORS.text.primary,
  },
  sectionLabel: {
    fontFamily: FONTS.medium,
    fontSize: 10,
    letterSpacing: 2.5,
    color: COLORS.text.secondary,
    marginTop: SIZES.lg,
    marginBottom: SIZES.sm,
    marginHorizontal: SIZES.md,
  },
  card: {
    marginHorizontal: SIZES.md,
    padding: SIZES.md,
    borderRadius: SIZES.radius.md,
    backgroundColor: COLORS.surfaceRaised,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.md,
    marginBottom: SIZES.lg,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceLight,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  avatarText: {
    flex: 1,
  },
  avatarActions: {
    flexDirection: 'row',
    gap: SIZES.md,
    marginTop: 6,
  },
  avatarAction: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.text.secondary,
  },
  avatarName: {
    fontFamily: FONTS.medium,
    fontSize: 18,
    color: COLORS.text.primary,
  },
  avatarMeta: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.text.secondary,
    marginTop: 2,
  },
  fieldLabel: {
    fontFamily: FONTS.regular,
    fontSize: 10,
    letterSpacing: 2,
    color: COLORS.text.secondary,
    marginBottom: SIZES.sm,
  },
  fieldLabelSpaced: {
    marginTop: SIZES.lg,
  },
  input: {
    fontFamily: FONTS.medium,
    fontSize: 16,
    color: COLORS.text.primary,
    backgroundColor: COLORS.surfaceLight,
    borderRadius: SIZES.radius.sm,
    paddingHorizontal: SIZES.md,
    paddingVertical: SIZES.sm + 4,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SIZES.sm,
  },
  pill: {
    paddingHorizontal: SIZES.md,
    paddingVertical: SIZES.sm,
    borderRadius: SIZES.radius.pill,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    backgroundColor: COLORS.surfaceLight,
  },
  pillActive: {
    backgroundColor: COLORS.text.primary,
    borderColor: COLORS.text.primary,
  },
  pillText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.text.secondary,
  },
  pillTextActive: {
    color: COLORS.background,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  stat: {
    alignItems: 'center',
  },
  statValue: {
    fontFamily: FONTS.bold,
    fontSize: 22,
    color: COLORS.text.primary,
  },
  statLabel: {
    fontFamily: FONTS.regular,
    fontSize: 11,
    letterSpacing: 1,
    color: COLORS.text.secondary,
    marginTop: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SIZES.sm + 2,
  },
  rowLabel: {
    fontFamily: FONTS.regular,
    fontSize: 15,
    color: COLORS.text.secondary,
  },
  rowValue: {
    fontFamily: FONTS.medium,
    fontSize: 15,
    color: COLORS.text.primary,
  },
  rowLink: {
    fontFamily: FONTS.medium,
    fontSize: 15,
    color: COLORS.text.primary,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.glassBorder,
  },
  legalTitle: {
    fontFamily: FONTS.medium,
    fontSize: 16,
    color: COLORS.text.primary,
    marginBottom: SIZES.sm,
  },
  legalBody: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.text.secondary,
    marginBottom: SIZES.sm,
  },
  infoRow: {
    paddingVertical: SIZES.sm,
  },
  smartContinueRow: { flexDirection: 'row', alignItems: 'center' },
  smartContinueText: { flex: 1, paddingRight: SIZES.md },
  infoDescription: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.text.secondary,
    marginTop: 4,
  },
});
