import React from 'react';
import { StyleSheet, Text, TouchableOpacity, StyleProp, ViewStyle } from 'react-native';
import { COLORS, SIZES, FONTS, THEME } from '../../constants/theme';

interface PillProps {
  label: string;
  isActive?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

export const Pill: React.FC<PillProps> = ({ label, isActive, onPress, style }) => {
  return (
    <TouchableOpacity 
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(isActive) }}
      accessibilityLabel={label}
      // 36pt tall like the Home filter row, with the touch area brought back to
      // 48pt so the target rule still holds.
      hitSlop={{ top: 6, bottom: 6 }}
      style={[
        styles.container,
        isActive ? styles.activeContainer : styles.inactiveContainer,
        style
      ]}
    >
      <Text style={[
        styles.label,
        isActive ? styles.activeLabel : styles.inactiveLabel
      ]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: SIZES.xs,
    borderRadius: SIZES.radius.pill,
    marginRight: SIZES.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // One selected treatment app-wide: cobalt fill, light label. The Home chips
  // already use it; the filters here used to fill white and read as a second
  // design.
  activeContainer: {
    backgroundColor: THEME.accent.chipFill,
  },
  inactiveContainer: {
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
  },
  label: {
    fontFamily: FONTS.medium,
    fontSize: 13,
  },
  activeLabel: {
    color: THEME.accent.chipText,
  },
  inactiveLabel: {
    color: COLORS.text.primary,
  }
});
