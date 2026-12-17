import React, { createContext, useContext } from 'react';
import { useFonts } from 'expo-font';
import { StyleSheet } from 'react-native';

const fontSources = {
  VibeSoraBold: require('../../../assets/fonts/Sora-Bold.ttf'),
  VibeInterRegular: require('../../../assets/fonts/Inter-Regular.ttf'),
};
const FontReady = createContext(false);
const rasterizedByPlatform = /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]/u;

export function VibeTypographyProvider({ children }: { children: React.ReactNode }) {
  const [loaded] = useFonts(fontSources);
  return <FontReady.Provider value={loaded}>{children}</FontReady.Provider>;
}

export function useVibeTypography() {
  const ready = useContext(FontReady);
  // Keep platform font shaping for song titles and metadata outside these faces' coverage.
  return {
    display: (text?: string) => ready && !(text && rasterizedByPlatform.test(text)) ? styles.display : undefined,
    body: (text?: string) => ready && !(text && rasterizedByPlatform.test(text)) ? styles.body : undefined,
  };
}

const styles = StyleSheet.create({
  display: { fontFamily: 'VibeSoraBold', fontWeight: 'normal' },
  body: { fontFamily: 'VibeInterRegular', fontWeight: 'normal' },
});
