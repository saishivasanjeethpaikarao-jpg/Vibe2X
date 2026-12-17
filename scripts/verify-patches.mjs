#!/usr/bin/env node
/**
 * A patch that silently fails to apply produces an app that looks fine and is
 * missing native behaviour - that is how lock-screen next/previous shipped
 * dead. This runs after patch-package and stops the install instead.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const CHECKS = [
  {
    name: 'expo-audio android transport controls',
    file: 'node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioPlayer.kt',
    expect: 'emitTransportControl',
    why: 'lock screen and notification next/previous are forwarded to JS by this patch',
  },
];

let failed = false;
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
