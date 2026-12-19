const { withGradleProperties } = require('expo/config-plugins');

/**
 * Pins the Android ABIs the app is built for.
 *
 * arm64-v8a only. Four ABIs put about 89 MB of native libraries in the APK, and
 * every one of them has to be copied and verified at install time, which is what
 * made installing on a budget phone slow enough to fail. arm64-v8a covers every
 * modern physical phone; the 32-bit and emulator payloads are what got dropped.
 *
 * To build for an emulator or an old 32-bit phone, override per build:
 *
 *   ./gradlew :app:assembleRelease -PreactNativeArchitectures=armeabi-v7a
 *
 * This lives in a config plugin because android/gradle.properties is
 * generated --  discards hand edits to it.
 */

const ARCHITECTURES = 'arm64-v8a';

module.exports = function withAndroidAbis(config) {
  return withGradleProperties(config, (cfg) => {
    const properties = cfg.modResults.filter(
      (item) => !(item.type === 'property' && item.key === 'reactNativeArchitectures')
    );

    properties.push({
      type: 'property',
      key: 'reactNativeArchitectures',
      value: ARCHITECTURES,
    });

    cfg.modResults = properties;
    return cfg;
  });
};
