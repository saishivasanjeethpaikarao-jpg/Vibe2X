import React, { useState } from 'react';
import { Image, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Music2 } from 'lucide-react-native';
import { THEME } from '../../constants/theme';

export function MusicArtwork({ uri, style, iconSize = 30 }: { uri?: string; style: StyleProp<ViewStyle>; iconSize?: number }) {
  const [failedUri, setFailedUri] = useState<string>();
  return <View style={[styles.frame, style]} accessible={false}>
    <Music2 size={iconSize} color={THEME.text.secondary} />
    {!!uri && failedUri !== uri && <Image source={{ uri }} resizeMode="cover" style={StyleSheet.absoluteFill}
      onError={() => setFailedUri(uri)} accessible={false} />}
  </View>;
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: THEME.surface.raised, alignItems: 'center', justifyContent: 'center' },
});
