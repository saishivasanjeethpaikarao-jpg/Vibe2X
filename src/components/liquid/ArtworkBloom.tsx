import React, { useEffect } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { ENABLE_ARTWORK_BLOOM } from '../../constants/visualFlags';

/** A small native-driver material shift, never a waveform or continuous artwork decode. */
export function ArtworkBloom({ active }: { active: boolean }) {
  const reducedMotion = useReducedMotion();
  // OS version is not a GPU benchmark. Keep every Android device static in this prototype.
  const supported = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26;
  const enabled = ENABLE_ARTWORK_BLOOM && active && !reducedMotion && supported;
  return enabled ? <BloomLayer /> : null;
}

function BloomLayer() {
  const phase = useSharedValue(0);
  useEffect(() => {
    phase.value = withRepeat(withTiming(1, { duration: 4800, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(phase);
  }, [phase]);
  const motion = useAnimatedStyle(() => ({ opacity: 0.18 + phase.value * 0.21, transform: [{ scale: 1 + phase.value * 0.045 }] }));
  return <Animated.View pointerEvents="none" style={[styles.layer, motion]}>
    <LinearGradient colors={['#9254FA', '#321549', 'transparent']} locations={[0, 0.43, 1]} style={StyleSheet.absoluteFill} />
  </Animated.View>;
}

const styles = StyleSheet.create({ layer: { position: 'absolute', left: 0, right: 0, top: 0, height: '72%' } });
