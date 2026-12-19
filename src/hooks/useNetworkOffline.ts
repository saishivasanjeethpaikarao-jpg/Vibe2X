import { useEffect, useState } from 'react';
import * as Network from 'expo-network';
import { connectivity } from '../offline/downloadFallback';

/**
 * Whether the phone is offline right now.
 *
 * Deliberately separate from the player's own connection tracking: Home needs
 * to know this while nothing is playing, which is exactly when the player has
 * no session to hang it on. Unknown state counts as online, so a flaky
 * network report never replaces Home with a downloads page for no reason.
 */
export function useNetworkOffline(): { offline: boolean; refresh: () => void } {
  const [offline, setOffline] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    const apply = (state: { type?: string; isConnected?: boolean; isInternetReachable?: boolean }) => {
      if (alive) setOffline(connectivity(state) === 'offline');
    };
    void Network.getNetworkStateAsync().then(apply).catch(() => {});
    const subscription = Network.addNetworkStateListener(apply);
    return () => {
      alive = false;
      subscription?.remove?.();
    };
  }, [nonce]);

  return { offline, refresh: () => setNonce((value) => value + 1) };
}
