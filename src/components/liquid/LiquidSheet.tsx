import React from 'react';
import { Modal, Platform, StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SIZES, THEME } from '../../constants/theme';
import { GlassSurface } from './GlassSurface';
import { FrostedPanel } from './FrostedPanel';

type Props = {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  keyboardOffset?: number;
  accessibilityLabel?: string;
  /** The cover to let read through the panel. Without it the sheet stays solid. */
  artUri?: string | null;
};

export function LiquidSheet({
  visible,
  onClose,
  children,
  style,
  keyboardOffset = 0,
  accessibilityLabel,
  artUri,
}: Props) {
  const insets = useSafeAreaInsets();
  const Surface = artUri ? FrostedPanel : GlassSurface;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.modal, artUri && styles.artModal]}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close sheet"
        />
        <Surface
          uri={artUri}
          style={[
            styles.sheet,
            {
              bottom: keyboardOffset,
              paddingBottom: keyboardOffset > 0 ? SIZES.lg : insets.bottom + SIZES.lg,
            },
            !artUri && { backgroundColor: Platform.OS === 'android' ? THEME.surface.raised : THEME.surface.glassStrong },
            style,
          ]}
          accessibilityLabel={accessibilityLabel}
        >
          <View style={styles.handle} />
          {children}
        </Surface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modal: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.44)' },
  artModal: { backgroundColor: 'rgba(0, 0, 0, 0.26)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    maxHeight: '82%',
    paddingTop: SIZES.sm,
    paddingHorizontal: SIZES.md,
    borderTopLeftRadius: SIZES.radius.lg,
    borderTopRightRadius: SIZES.radius.lg,
    borderBottomWidth: 0,
  },
  handle: {
    width: 38,
    height: 4,
    alignSelf: 'center',
    borderRadius: 2,
    backgroundColor: THEME.text.disabled,
    marginBottom: SIZES.md,
  },
});
