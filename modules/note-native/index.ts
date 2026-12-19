import NoteNativeModule from './src/NoteNativeModule';
import { NativeStreamResult, PlatformInfo } from './src/NoteNative.types';

export * from './src/NoteNative.types';
export { default as NoteNativeModule } from './src/NoteNativeModule';

/** True when this binary actually contains the Vibe2X native module. */
export function isNoteNativeAvailable(): boolean {
  return NoteNativeModule != null;
}

/**
 * Proof-of-connection call across the TypeScript -> Kotlin boundary.
 * Returns null instead of throwing when the native module is absent.
 */
export function getPlatformInfo(): PlatformInfo | null {
  return NoteNativeModule?.getPlatformInfo() ?? null;
}

/**
 * Average colour of a cover image, decoded on the device.
 *
 * Never throws: a missing module, an unreachable cover or a corrupt file all
 * come back as null, and the caller keeps its flat ground.
 */
export async function sampleArtworkColor(
  url: string
): Promise<{ r: number; g: number; b: number } | null> {
  const detailed = await sampleArtworkColorDetailed(url);
  return detailed.ok ? { r: detailed.r, g: detailed.g, b: detailed.b } : null;
}

export type ArtworkSample =
  | { ok: true; r: number; g: number; b: number }
  | { ok: false; reason: 'module-missing' | 'fetch-failed' | 'decode-failed' | 'empty-image'; detail: string | null };

/** The same sample, with the reason when it produced nothing. */
export async function sampleArtworkColorDetailed(url: string): Promise<ArtworkSample> {
  const module = NoteNativeModule;
  if (!module) return { ok: false, reason: 'module-missing', detail: 'the native module is not registered' };
  try {
    const raw = (await module.sampleArtworkColor(url)) as { r?: number; g?: number; b?: number; reason?: string; detail?: string } | null;
    if (raw && typeof raw.r === 'number') return { ok: true, r: raw.r, g: raw.g ?? 0, b: raw.b ?? 0 };
    const reason = raw?.reason;
    const detail = typeof raw?.detail === 'string' ? raw.detail : null;
    if (reason === 'decode') return { ok: false, reason: 'decode-failed', detail };
    if (reason === 'empty') return { ok: false, reason: 'empty-image', detail };
    return { ok: false, reason: 'fetch-failed', detail };
  } catch (error) {
    return { ok: false, reason: 'fetch-failed', detail: error instanceof Error ? error.message : null };
  }
}

/**
 * Resolve a YouTube video id to a playable progressive audio stream using the
 * native NewPipe Extractor.
 *
 * Never throws: a missing module or a failed extraction both come back as a
 * structured failure result.
 */
export async function resolveYouTubeStream(
  videoId: string
): Promise<NativeStreamResult> {
  const module = NoteNativeModule;
  if (!module) {
    return {
      ok: false,
      reason: 'module_unavailable',
      message: 'NoteNative is not present in this binary',
    };
  }

  try {
    return await module.resolveYouTubeStream(videoId);
  } catch (e) {
    // A bridge-level failure (rather than an extraction failure) still has to
    // arrive as data, not as a thrown error.
    return {
      ok: false,
      reason: 'unknown',
      message: e instanceof Error ? e.message : String(e),
    };
  }
}
