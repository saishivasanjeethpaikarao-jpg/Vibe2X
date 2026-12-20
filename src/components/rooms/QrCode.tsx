import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { encodeQr, qrPath } from '../../rooms/qr';

/**
 * A room invite, as a code a phone can read across a room.
 *
 * Deliberately light: a QR needs contrast against its quiet zone, and a dark
 * code on a dark sheet is the one thing that makes a QR not scan. The white
 * ground is the quiet zone, not decoration.
 */
export function QrCode({ text, size = 240 }: { text: string; size?: number }) {
  const matrix = useMemo(() => {
    try {
      return encodeQr(text);
    } catch {
      return null;
    }
  }, [text]);

  if (!matrix) return null;

  // Four modules of quiet zone, which the spec asks for and cameras need.
  const quiet = 4;
  const total = matrix.size + quiet * 2;
  const moduleSize = size / total;

  return (
    <View style={[styles.ground, { width: size, height: size }]} accessibilityRole="image" accessibilityLabel="Room invite QR code">
      <Svg width={size} height={size}>
        <Path
          d={qrPath(matrix, moduleSize)}
          fill="#000000"
          transform={`translate(${quiet * moduleSize}, ${quiet * moduleSize})`}
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  ground: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
  },
});
