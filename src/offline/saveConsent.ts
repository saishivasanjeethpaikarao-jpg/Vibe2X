import { readJson, writeJson } from '../core/storage';

// Independent keys keep overlapping approvals from overwriting one another.
const consentKey = (trackId: string) => `vibe2x:offline:mobile-data-consent:${trackId}`;

export async function hasMobileDataConsent(trackId: string): Promise<boolean> {
  return await readJson(consentKey(trackId), false) === true;
}

export async function grantMobileDataConsent(trackId: string): Promise<void> {
  await writeJson(consentKey(trackId), true);
}
