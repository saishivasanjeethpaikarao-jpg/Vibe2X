const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

/**
 * The launch window, built from `expo.splash` in app.json.
 *
 * Expo's bare template ships a placeholder `splashscreen_logo.png` -- a white
 * sheet with a light grid and three circles -- and its theme uses that image as
 * the window background. Because the theme points at a bitmap, the image is
 * stretched to the window, so on a tall phone the circles come out as ellipses.
 * Until something replaces it, that white sheet is the first thing anyone sees
 * of the app, in front of a black app and its own black launch screen.
 *
 * SDK 57 handles `expo.splash` inside the `expo-splash-screen` config plugin,
 * which this project does not depend on. Rather than add a native package for
 * one image, this plugin applies the same two settings the config asks for:
 * a black window background, and the app's own mark centred at the same size
 * the in-app launch screen uses, so the handoff from the system window to the
 * app is black to black with no white flash between them.
 */

const MARK_DP = 210;

function splashFrom(config) {
  const splash = config.splash || {};
  const image = splash.image || './assets/splash-icon.png';
  const backgroundColor = splash.backgroundColor || '#000000';
  return { image, backgroundColor };
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function layerList(backgroundColor) {
  return `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item android:drawable="@color/splashscreen_background" />
    <item
        android:width="${MARK_DP}dp"
        android:height="${MARK_DP}dp"
        android:gravity="center">
        <bitmap android:gravity="fill" android:src="@drawable/splashscreen_icon" />
    </item>
</layer-list>
`;
}

function writeColors(resDir, backgroundColor) {
  const file = path.join(resDir, 'values', 'colors.xml');
  let xml = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '<resources>\n</resources>\n';
  const entry = `<color name="splashscreen_background">${escapeXml(backgroundColor)}</color>`;
  if (/<color name="splashscreen_background">[^<]*<\/color>/.test(xml)) {
    xml = xml.replace(/<color name="splashscreen_background">[^<]*<\/color>/, entry);
  } else {
    xml = xml.replace(/<\/resources>/, `  ${entry}\n</resources>`);
  }
  fs.writeFileSync(file, xml);
}

module.exports = function withSplashScreen(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const { image, backgroundColor } = splashFrom(cfg);
      const projectRoot = cfg.modRequest.projectRoot;
      const resDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');

      const source = path.resolve(projectRoot, image);
      if (!fs.existsSync(source)) {
        throw new Error(`[withSplashScreen] splash image not found: ${source}`);
      }

      // The template's stretched bitmap has to go, or it wins over the
      // layer-list on any device whose density matches one of its folders.
      for (const entry of fs.readdirSync(resDir)) {
        if (!entry.startsWith('drawable')) continue;
        const logo = path.join(resDir, entry, 'splashscreen_logo.png');
        if (fs.existsSync(logo)) fs.unlinkSync(logo);
      }

      const nodpi = path.join(resDir, 'drawable-nodpi');
      fs.mkdirSync(nodpi, { recursive: true });
      fs.copyFileSync(source, path.join(nodpi, 'splashscreen_icon.png'));

      const drawable = path.join(resDir, 'drawable');
      fs.mkdirSync(drawable, { recursive: true });
      fs.writeFileSync(path.join(drawable, 'splashscreen_logo.xml'), layerList(backgroundColor));

      writeColors(resDir, backgroundColor);
      return cfg;
    },
  ]);
};
