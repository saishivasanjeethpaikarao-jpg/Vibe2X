export type LaunchRoute = 'home' | 'player';

/**
 * Where a launch should land.
 *
 * The app icon and every ordinary launch go Home. Only the media card asks for
 * the player, and it says so in the intent's data, which reaches us as
 * `vibe2x://now-playing`. If that never arrives, the app lands Home, which is
 * the behaviour he asked for either way.
 */
export function launchRouteFromUrl(url: string | null | undefined): LaunchRoute {
  if (!url) return 'home';
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'vibe2x:') return 'home';
    const route = `${parsed.host}${parsed.pathname}`.toLowerCase();
    return route.includes('now-playing') || route.includes('nowplaying') ? 'player' : 'home';
  } catch {
    return 'home';
  }
}
