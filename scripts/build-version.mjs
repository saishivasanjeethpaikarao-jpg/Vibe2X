#!/usr/bin/env node
/**
 * One build number, spelled everywhere it appears.
 *
 * Every Vibe2X build used to share the version name 0.1.0, so Settings, the
 * update sheet and Android's App info could not tell 26 from 27 and the only
 * thing that moved was versionCode. Now the version name carries the build
 * number (0.1.27), versionCode is the same number as an integer, and the two
 * are checked against each other before a build goes out.
 *
 *   node scripts/build-version.mjs --set 27   # write it into app.json
 *   node scripts/build-version.mjs --check    # fail if they disagree
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const VERSION_PREFIX = '0.1';

export function versionNameFor(buildNumber) {
  if (!Number.isInteger(buildNumber) || buildNumber < 1) throw new Error(`build number must be a positive integer, got ${buildNumber}`);
  return `${VERSION_PREFIX}.${buildNumber}`;
}

/** Problems with a config, in words a build log can act on. */
export function versionProblems(config) {
  const problems = [];
  const expo = config?.expo ?? {};
  const versionCode = expo?.android?.versionCode;
  const version = expo?.version;
  if (!Number.isInteger(versionCode) || versionCode < 1) problems.push('android.versionCode must be a positive integer');
  if (typeof version !== 'string' || !version) problems.push('version is missing');
  if (Number.isInteger(versionCode) && versionCode >= 1 && typeof version === 'string') {
    const expected = versionNameFor(versionCode);
    if (version !== expected) problems.push(`version ${version} does not carry build ${versionCode}; expected ${expected}`);
  }
  const iosBuild = expo?.ios?.buildNumber;
  if (iosBuild !== undefined && Number.isInteger(versionCode) && String(versionCode) !== String(iosBuild)) {
    problems.push(`ios.buildNumber ${iosBuild} disagrees with android.versionCode ${versionCode}`);
  }
  return problems;
}

export function withBuildNumber(config, buildNumber) {
  const next = JSON.parse(JSON.stringify(config));
  next.expo.version = versionNameFor(buildNumber);
  next.expo.android = { ...(next.expo.android ?? {}), versionCode: buildNumber };
  if (next.expo.ios) next.expo.ios.buildNumber = String(buildNumber);
  return next;
}

function main(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  const appJsonPath = join(here, '..', 'app.json');
  const raw = readFileSync(appJsonPath, 'utf8');
  const config = JSON.parse(raw);

  if (argv.includes('--set')) {
    const index = argv.indexOf('--set');
    const buildNumber = Number.parseInt(argv[index + 1] ?? '', 10);
    const next = withBuildNumber(config, buildNumber);
    writeFileSync(appJsonPath, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`[build-version] app.json now names build ${buildNumber} (version ${next.expo.version})`);
    return 0;
  }

  const problems = versionProblems(config);
  if (problems.length) {
    for (const problem of problems) console.error(`[build-version] ${problem}`);
    return 1;
  }
  console.log(`[build-version] version ${config.expo.version} matches versionCode ${config.expo.android.versionCode}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
