import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FONTS, SIZES, THEME, TYPE } from '../../constants/theme';
import { useTheme } from '../../theme/ThemeProvider';
import { UpdateManifest } from '../../features/appUpdate/versionManifest';

type Props = {
  manifest: UpdateManifest | null;
  currentVersion: string;
  onDownload: () => Promise<boolean> | void;
  /** Remembers this version so the prompt does not come back for it. */
  onSkip: () => void;
  onDismiss: () => void;
};

/**
 * A sideloaded app cannot install itself, so this prompt is deliberately honest:
 * it says a new build exists, what changed, and that the download opens the
 * system installer.
 */
export function UpdatePrompt({ manifest, currentVersion, onDownload, onSkip, onDismiss }: Props) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (manifest) {
      setBusy(false);
      setFailed(false);
    }
  }, [manifest]);

  if (!manifest) return null;

  const download = async () => {
    setBusy(true);
    setFailed(false);
    const opened = await onDownload();
    setBusy(false);
    if (opened === false) setFailed(true);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.eyebrow}>UPDATE AVAILABLE</Text>
          <Text style={styles.title}>Version {manifest.version}</Text>
          <Text style={styles.meta}>You are on {currentVersion}</Text>

          {manifest.notes.length > 0 && (
            <View style={styles.notes}>
              {manifest.notes.map((note) => (
                <View key={note} style={styles.noteRow}>
                  <View style={[styles.bullet, { backgroundColor: theme.accent }]} />
                  <Text style={styles.note}>{note}</Text>
                </View>
              ))}
            </View>
          )}

          <TouchableOpacity
            style={[styles.primary, { backgroundColor: theme.accent }]}
            onPress={download}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Update to version ${manifest.version}`}
          >
            {busy ? <ActivityIndicator color={THEME.text.inverse} /> : <Text style={styles.primaryText}>Update</Text>}
          </TouchableOpacity>

          <Text style={styles.hint}>
            {failed
              ? 'Could not start the download. Open Settings and copy the update address to try again.'
              : 'The build downloads here, then Android asks you to confirm the install. One tap, and it is yours.'}
          </Text>

          <TouchableOpacity style={styles.secondary} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Not now">
            <Text style={styles.secondaryText}>Not now</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={onSkip} accessibilityRole="button" accessibilityLabel={`Skip version ${manifest.version}`}>
            <Text style={styles.secondaryText}>Skip this version</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.82)', justifyContent: 'center', paddingHorizontal: SIZES.lg },
  card: {
    backgroundColor: THEME.background.elevated,
    borderRadius: SIZES.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
    padding: SIZES.lg,
  },
  eyebrow: { ...TYPE.caption, letterSpacing: 1.6, color: THEME.text.secondary },
  title: { marginTop: SIZES.sm, fontFamily: FONTS.bold, fontSize: 24, lineHeight: 30, color: THEME.text.primary },
  meta: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 14, color: THEME.text.secondary },
  notes: { marginTop: SIZES.md, gap: SIZES.sm },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SIZES.sm },
  bullet: { width: 5, height: 5, borderRadius: 3, marginTop: 7, backgroundColor: THEME.accent.action },
  note: { flex: 1, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: THEME.text.primary },
  primary: {
    marginTop: SIZES.lg,
    minHeight: 52,
    borderRadius: SIZES.radius.md,
    backgroundColor: THEME.accent.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontFamily: FONTS.bold, fontSize: 15, color: THEME.text.inverse },
  hint: { marginTop: SIZES.sm, fontFamily: FONTS.regular, fontSize: 12, lineHeight: 17, color: THEME.text.secondary },
  secondary: { marginTop: SIZES.sm, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.secondary },
});
