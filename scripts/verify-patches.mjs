#!/usr/bin/env node
/**
 * A patch that silently fails to apply produces an app that looks fine and is
 * missing native behaviour - that is how lock-screen next/previous shipped
 * dead. This runs after patch-package and stops the install instead.
 */
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const CHECKS = [
  {
    name: 'expo-audio android transport controls',
    file: 'node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioPlayer.kt',
    expect: 'emitTransportControl',
    why: 'lock screen and notification next/previous are forwarded to JS by this patch',
  },
  {
    name: 'the transport emit compiles',
    file: 'node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioPlayer.kt',
    expect: 'import kotlinx.coroutines.launch',
    why: 'mainQueue.launch needs that import; without it the module does not compile at all',
  },
  {
    name: 'transport commands are advertised to the system',
    file: 'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/MetadataInjectingPlayer.kt',
    expect: 'TRANSPORT_COMMANDS',
    why: 'the notification, lock screen and quick settings buttons come from this one list',
  },
  {
    name: 'the session hands the player commands to controllers',
    file: 'node_modules/expo-audio/android/src/main/java/expo/modules/audio/service/AudioMediaSessionCallback.kt',
    expect: 'session.player.availableCommands',
    why: 'a hand-built command list here is what let the surfaces disagree',
  },
];

/**
 * expo-audio ships a prebuilt AAR in local-maven-repo and Expo autolinking
 * prefers it unless the module is listed under buildFromSource. With the AAR in
 * play, Gradle never compiles the patched Kotlin: the patch applies, this guard
 * passes, and the phone still runs the stock module. That is exactly how two
 * builds shipped without transport controls.
 *
 * The prebuilt artifact is removed here so the only way to build is from the
 * patched sources. If the autolinking setting below is ever lost, the Gradle
 * build fails loudly instead of silently shipping the stock module.
 */
const prebuilt = resolve(process.cwd(), 'node_modules/expo-audio/local-maven-repo');
if (existsSync(prebuilt)) {
  rmSync(prebuilt, { recursive: true, force: true });
  console.log('[verify-patches] removed the prebuilt expo-audio AAR so Gradle builds the patched source');
}

let failed = false;

try {
  const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
  const buildFromSource = pkg?.expo?.autolinking?.android?.buildFromSource ?? [];
  if (!Array.isArray(buildFromSource) || !buildFromSource.includes('expo-audio')) {
    console.error('[verify-patches] package.json is missing expo.autolinking.android.buildFromSource: ["expo-audio"].');
    console.error('[verify-patches] Without it Expo autolinking uses the stock expo-audio AAR and none of the native transport patch is compiled.');
    failed = true;
  }
} catch (error) {
  console.error(`[verify-patches] could not read package.json: ${error.message}`);
  failed = true;
}
for (const check of CHECKS) {
  const path = resolve(process.cwd(), check.file);
  if (!existsSync(path)) {
    console.error(`[verify-patches] ${check.name}: ${check.file} is missing. Run the install again with scripts enabled.`);
    failed = true;
    continue;
  }
  if (!readFileSync(path, 'utf8').includes(check.expect)) {
    console.error(`[verify-patches] ${check.name}: "${check.expect}" is not present in ${check.file}.`);
    console.error(`[verify-patches] The patch did not apply, so ${check.why}. Refusing to continue.`);
    failed = true;
  }
}
if (failed) {
  console.error('[verify-patches] Run `npx patch-package` (without --ignore-scripts) before building.');
  process.exit(1);
}
console.log('[verify-patches] all native patches present');
