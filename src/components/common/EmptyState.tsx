import React from 'react';
import {
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { FONTS, SIZES, THEME, TYPE } from '../../constants/theme';

export interface EmptyStateProps {
  /** Short headline, e.g. "No songs here yet". */
  title: string;
  /** One plain sentence explaining what will appear here, or what to do next. */
  message?: string;
  /**
   * Optional icon node (e.g. a lucide-react-native icon sized ~28).
   * Passed in by the caller so this component stays icon-set agnostic.
   */
  icon?: React.ReactNode;
  /** Optional single call to action, e.g. "Browse music". */
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The one empty-state treatment for list screens (Library, Search results,
 * Queue, History, Downloads): centred icon disc, title, one-line message and
 * at most one action. Flat surface, hairline border, theme tokens only — no
 * gradients or glows, album art carries the colour elsewhere.
 *
 * Usage as a FlatList empty component:
 *   ListEmptyComponent={
 *     <EmptyState title="Nothing here yet" message="Songs you save will show up here." />
 *   }
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  message,
  icon,
  actionLabel,
  onAction,
  style,
  testID,
}) => {
  const showAction = Boolean(actionLabel && onAction);
  return (
    <View
      testID={testID}
      accessibilityRole="summary"
      accessibilityLabel={message ? `${title}. ${message}` : title}
      style={[styles.container, style]}
    >
      {icon ? <View style={styles.iconDisc}>{icon}</View> : null}
      <Text style={styles.title}>{title}</Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {showAction ? (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={styles.action}
        >
          <Text style={styles.actionLabel}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SIZES.xl,
    paddingVertical: SIZES.xxl,
  },
  iconDisc: {
    width: 64,
    height: 64,
    borderRadius: SIZES.radius.pill,
    backgroundColor: THEME.surface.glass,
    borderWidth: 1,
    borderColor: THEME.border.glass,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SIZES.md,
  },
  title: {
    ...TYPE.section,
    fontFamily: FONTS.bold,
    color: THEME.text.primary,
    textAlign: 'center',
  },
  message: {
    ...TYPE.body,
    fontFamily: FONTS.regular,
    color: THEME.text.secondary,
    textAlign: 'center',
    marginTop: SIZES.sm,
    maxWidth: 320,
  },
  action: {
    minHeight: SIZES.touchTarget,
    marginTop: SIZES.lg,
    paddingHorizontal: SIZES.lg,
    borderRadius: SIZES.radius.pill,
    backgroundColor: THEME.accent.chipFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: THEME.accent.chipText,
  },
});

export default EmptyState;
