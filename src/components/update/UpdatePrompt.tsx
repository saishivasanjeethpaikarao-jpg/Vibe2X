import React from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FONTS, SIZES, THEME, TYPE } from '../../constants/theme';
import { useTheme } from '../../theme/ThemeProvider';
import { UpdateActionId, UpdateView } from '../../features/appUpdate/updateState';
import { UpdateManifest } from '../../features/appUpdate/versionManifest';

type Props = {
  view: UpdateView;
  manifest: UpdateManifest | null;
  onAction: (action: UpdateActionId) => void;
  onDismiss: () => void;
};

/**
 * The update sheet, drawn entirely from the phase it is in.
 *
 * Every word and every button comes from updateView(), so a phase with no
 * applicable action shows none: the sheet cannot offer Install after an
 * install, and it cannot offer anything at all while it is busy.
 */
export function UpdatePrompt({ view, manifest, onAction, onDismiss }: Props) {
  const theme = useTheme();
  const notes = view.showNotes && manifest ? manifest.notes : [];

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          {!!view.eyebrow && <Text style={styles.eyebrow}>{view.eyebrow}</Text>}
          <Text style={styles.title}>{view.title}</Text>
          <Text style={styles.meta}>{view.body}</Text>

          {notes.length > 0 && (
            <View style={styles.notes}>
              {notes.map((note) => (
                <View key={note} style={styles.noteRow}>
                  <View style={[styles.bullet, { backgroundColor: theme.accent }]} />
                  <Text style={styles.note}>{note}</Text>
                </View>
              ))}
            </View>
          )}

          {view.phase === 'downloading' && (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { backgroundColor: theme.accent, width: view.progress === null ? '35%' : `${Math.round(view.progress * 100)}%` },
                ]}
              />
            </View>
          )}

          {view.actions.filter((action) => action.primary).map((action) => (
            <TouchableOpacity
              key={action.id}
              style={[styles.primary, { backgroundColor: theme.accent }]}
              onPress={() => onAction(action.id)}
              accessibilityRole="button"
              accessibilityLabel={action.label}
            >
              {view.busy ? <ActivityIndicator color={THEME.text.inverse} /> : <Text style={styles.primaryText}>{action.label}</Text>}
            </TouchableOpacity>
          ))}

          {view.actions.filter((action) => !action.primary).map((action) => (
            <TouchableOpacity
              key={action.id}
              style={styles.secondary}
              onPress={() => onAction(action.id)}
              accessibilityRole="button"
              accessibilityLabel={action.label}
            >
              <Text style={styles.secondaryText}>{action.label}</Text>
            </TouchableOpacity>
          ))}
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
  meta: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: THEME.text.secondary },
  notes: { marginTop: SIZES.md, gap: SIZES.sm },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SIZES.sm },
  bullet: { width: 5, height: 5, borderRadius: 3, marginTop: 7, backgroundColor: THEME.accent.action },
  note: { flex: 1, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: THEME.text.primary },
  progressTrack: { marginTop: SIZES.md, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: THEME.surface.raised },
  progressFill: { height: 4, borderRadius: 2 },
  primary: {
    marginTop: SIZES.lg,
    minHeight: 52,
    borderRadius: SIZES.radius.md,
    backgroundColor: THEME.accent.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontFamily: FONTS.bold, fontSize: 15, color: THEME.text.inverse },
  secondary: { marginTop: SIZES.sm, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.secondary },
});
