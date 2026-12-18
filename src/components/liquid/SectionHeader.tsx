import React from 'react';
import { StyleSheet, Text, TextStyle, TouchableOpacity, View } from 'react-native';
import { FONTS, SIZES, THEME, TYPE } from '../../constants/theme';

type Props = { title: string; actionLabel?: string; onAction?: () => void; titleStyle?: TextStyle };

export const SectionHeader = React.memo(function SectionHeader({
  title,
  actionLabel,
  onAction,
  titleStyle,
}: Props) {
  return (
    <View style={styles.container}>
      <Text style={[styles.title, titleStyle]} accessibilityRole="header" numberOfLines={2}>{title}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          style={styles.action}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Text style={styles.actionLabel}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    minHeight: 48,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: SIZES.lg,
    marginBottom: SIZES.sm,
  },
  // The title takes the room it needs and wraps; the action keeps its own
  // column so a long shelf name never rides up into it.
  title: { ...TYPE.section, fontFamily: FONTS.medium, color: THEME.text.primary, flex: 1, marginRight: SIZES.sm },
  action: { minHeight: 48, justifyContent: 'center', paddingLeft: SIZES.sm, flexShrink: 0 },
  actionLabel: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
});
