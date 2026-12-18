const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Makes Vibe2X a first-class Android music app.
 *
 * Two things, both manifest-only:
 *
 * 1. `android.intent.category.APP_MUSIC` on the launcher filter, so Android
 *    offers Vibe2X wherever it asks which music app to use.
 * 2. A VIEW filter for `audio/*` over content and file URIs, so an audio file
 *    opened from a file manager can resolve to Vibe2X and can be set as the
 *    default for audio.
 *
 * This does not add a MediaBrowserService. Media buttons and Bluetooth only
 * reach the app through a session that is wired to the real player, and a stub
 * service would take those button presses and do nothing with them, which is
 * worse than not being listed at all. That piece needs a bridge into the player
 * and its own compile cycle.
 */

const AUDIO_VIEW = {
  action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
  category: [
    { $: { 'android:name': 'android.intent.category.DEFAULT' } },
    { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
  ],
  data: [
    { $: { 'android:scheme': 'content', 'android:mimeType': 'audio/*' } },
    { $: { 'android:scheme': 'file', 'android:mimeType': 'audio/*' } },
  ],
};

module.exports = function withMusicApp(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const application = manifest.application?.[0];
    if (!application) return cfg;

    const activity = (application.activity ?? []).find(
      (entry) => entry.$?.['android:name'] === '.MainActivity'
    );
    if (!activity) return cfg;

    activity['intent-filter'] = activity['intent-filter'] ?? [];

    // 1. The music app category rides on the existing launcher filter.
    const launcher = activity['intent-filter'].find((filter) =>
      (filter.action ?? []).some(
        (action) => action.$?.['android:name'] === 'android.intent.action.MAIN'
      )
    );
    if (launcher) {
      launcher.category = launcher.category ?? [];
      const hasMusic = launcher.category.some(
        (category) => category.$?.['android:name'] === 'android.intent.category.APP_MUSIC'
      );
      if (!hasMusic) {
        launcher.category.push({ $: { 'android:name': 'android.intent.category.APP_MUSIC' } });
      }
    }

    // 2. Opening an audio file offers Vibe2X, once.
    const hasAudioView = activity['intent-filter'].some((filter) =>
      (filter.data ?? []).some((data) => data.$?.['android:mimeType'] === 'audio/*')
    );
    if (!hasAudioView) activity['intent-filter'].push(AUDIO_VIEW);

    cfg.modResults.manifest = manifest;
    return cfg;
  });
};
