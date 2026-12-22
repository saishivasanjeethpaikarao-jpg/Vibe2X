import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

/**
 * The three moving bars Spotify shows on the row that is playing.
 *
 * Only the playing row mounts this, so the cost is three shared values for one
 * row rather than an animation per list item. Reduced Motion holds the bars at
 * fixed heights: the state is still readable, nothing moves.
 */
export function PlayingBars({ color }: { color: string }) {
  const reducedMotion = useReducedMotion();
  const first = useSharedValue(9);
  const second = useSharedValue(15);
  const third = useSharedValue(7);

  useEffect(() => {
    if (reducedMotion) return;
    const loop = (value: typeof first, low: number, high: number, duration: number) => {
      value.value = low;
      value.value = withRepeat(
        withTiming(high, { duration, easing: Easing.inOut(Easing.quad) }),
        -1,
        true
      );
    };
    loop(first, 5, 15, 520);
    loop(second, 8, 15, 700);
    loop(third, 4, 12, 440);
    return () => {
      cancelAnimation(first);
      cancelAnimation(second);
      cancelAnimation(third);
    };
  }, [first, second, third, reducedMotion]);

  const firstStyle = useAnimatedStyle(() => ({ height: first.value }));
  const secondStyle = useAnimatedStyle(() => ({ height: second.value }));
  const thirdStyle = useAnimatedStyle(() => ({ height: third.value }));

  return (
    <View style={styles.row} accessible accessibilityLabel="Now playing">
      <Animated.View style={[styles.bar, { backgroundColor: color }, firstStyle]} />
      <Animated.View style={[styles.bar, { backgroundColor: color }, secondStyle]} />
      <Animated.View style={[styles.bar, { backgroundColor: color }, thirdStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 16 },
  bar: { width: 2.5, borderRadius: 1.5 },
});
