const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Lets the room serve audio over plain HTTP on the local network.
 *
 * A room is a phone serving files to phones next to it, over an address like
 * 192.168.43.1. There is no certificate for that address and no way to get
 * one, so the audio URL is http. Android blocks cleartext from API 28 unless
 * the app says otherwise, and it blocks it in release builds only, which is
 * exactly the build that would ship.
 *
 * This is app-wide rather than per-domain because a room's host address
 * changes with the network, and a network security config cannot express a
 * range. Every other request the app makes is HTTPS and stays HTTPS: this flag
 * permits cleartext, it does not redirect anything.
 *
 * Verified by the release-build check in docs/ROOMS.md. If that check is not
 * run, this is the setting that silently makes every guest's audio fail.
 */
module.exports = function withRoomNet(config) {
  return withAndroidManifest(config, (cfg) => {
    const application = cfg.modResults.manifest.application?.[0];
    if (!application) return cfg;
    application.$ = application.$ ?? {};
    application.$['android:usesCleartextTraffic'] = 'true';
    return cfg;
  });
};
