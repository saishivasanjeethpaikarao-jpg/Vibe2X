import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { SIZES } from '../../constants/theme';
import { usePlayer } from '../../hooks/usePlayer';

export function usePlayerClearance() {
  const tabBarHeight = useBottomTabBarHeight();
  const { currentTrack, pendingTrack, transitionFeedback } = usePlayer();
  const hasPlayer = Boolean(currentTrack || (pendingTrack && transitionFeedback !== 'hidden'));
  return { tabBarHeight, contentBottom: tabBarHeight + (hasPlayer ? SIZES.miniPlayerClearance : 0) + SIZES.lg };
}
