import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { SIZES } from '../../constants/theme';
import { MINI_PLAYER_HEIGHT } from './MiniPlayer';
import { usePlayer } from '../../hooks/usePlayer';

export function usePlayerClearance() {
  const tabBarHeight = useBottomTabBarHeight();
  const { currentTrack, pendingTrack, transitionFeedback } = usePlayer();
  const hasPlayer = Boolean(currentTrack || (pendingTrack && transitionFeedback !== 'hidden'));
  // Clear the floating bar by its real height plus a gap, then the safe area.
  // A flat constant here is how content ended up underneath the bar.
  const clearance = Math.max(MINI_PLAYER_HEIGHT, SIZES.miniPlayerClearance) + SIZES.sm;
  return { tabBarHeight, contentBottom: tabBarHeight + (hasPlayer ? clearance : 0) + SIZES.lg };
}
