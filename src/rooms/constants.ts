/**
 * The room's timing policy, in one place, so the code and the design document
 * cannot drift apart.
 *
 * Every number here is a design target. The readout measures what actually
 * happens on a device; these are the thresholds it is judged against.
 */

/** How far ahead a track change is scheduled, so every guest can pre-roll. */
export const PRE_ROLL_MS = 2500;
/** One extension, when a guest is still loading at the last moment. */
export const EXTENSION_MS = 1500;
/** Below this, a measured offset is inside the noise of the seek itself. */
export const DEADBAND_MS = 15;
/** Above this, a rate trim cannot close the gap fast enough: seek instead. */
export const HARD_SEEK_MS = 120;
/** The size of a trim. 0.5% closes 60 ms in about twelve seconds. */
export const TRIM_RATE = 0.005;
/** A trim ends once the offset is this small. */
export const TRIM_EXIT_MS = 10;
/** How often the guest compares its position with the timeline. */
export const EVALUATION_INTERVAL_MS = 500;
/** How long after a seek the player is not believed. */
export const SETTLE_MS = 1500;
/** Initial estimate of how long play() takes to produce sound. */
export const STARTUP_LEAD_MS = 60;
/** Clock probes: a burst on join, then one every few seconds. */
export const PROBE_BURST = 12;
export const PROBE_BURST_GAP_MS = 100;
export const PROBE_INTERVAL_MS = 5000;
export const PROBE_WINDOW = 12;
/** A sample this much slower than the best one is congestion, not a clock. */
export const PROBE_REJECT_FACTOR = 3;
/** Room limits. A phone access point gets unhappy well before this. */
export const MAX_MEMBERS = 10;
export const MAX_QUEUE = 200;
/** The click track: a burst every two seconds for twenty seconds. */
export const CLICK_INTERVAL_MS = 2000;
export const CLICK_TRACK_SECONDS = 20;
/** How often a guest reports its measured numbers to the host. */
export const STATUS_INTERVAL_MS = 1000;
/** A guest that says nothing for this long is shown as disconnected. */
export const MEMBER_SILENCE_MS = 6000;
