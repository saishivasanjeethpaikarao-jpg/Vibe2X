/**
 * Decides what one swipe on the artwork means, and makes sure it only ever
 * counts once.
 *
 * The gesture itself runs on the UI thread, but the action it triggers is a
 * React state change, so the two can disagree about how many times the gesture
 * ended: a cancel that arrives with the end, a re-attach while the finger is
 * still down, or a fast second swipe during the slide-out all used to advance
 * the queue again. One gesture is one track, and the window is how long the
 * slide-out plus the track change takes.
 */

/** Direction of a swipe: 1 next, -1 previous, 0 nothing. */
export function swipeDirection(translationX: number, velocityX: number, distance = 60, speed = 500): 1 | -1 | 0 {
  if (translationX < -distance || velocityX < -speed) return 1;
  if (translationX > distance || velocityX > speed) return -1;
  return 0;
}

export type SwipeGuard = {
  /** True the first time within the window, false for repeats inside it. */
  tryAcquire: () => boolean;
  /** Ends the window early, when the transition has clearly finished. */
  release: () => void;
  /** Whether a transition is currently holding the guard. */
  isHeld: () => boolean;
};

export function createSwipeGuard(windowMs = 600, now: () => number = () => Date.now()): SwipeGuard {
  let heldUntil = 0;
  return {
    tryAcquire() {
      const at = now();
      if (at < heldUntil) return false;
      heldUntil = at + windowMs;
      return true;
    },
    release() {
      heldUntil = 0;
    },
    isHeld() {
      return now() < heldUntil;
    },
  };
}
