import { describe, expect, it } from 'vitest';
import { createSwipeGuard, swipeDirection } from '../swipeGuard';

describe('swipe direction', () => {
  it('reads a leftward drag or flick as next', () => {
    expect(swipeDirection(-80, 0)).toBe(1);
    expect(swipeDirection(-10, -900)).toBe(1);
  });

  it('reads a rightward drag or flick as previous', () => {
    expect(swipeDirection(80, 0)).toBe(-1);
    expect(swipeDirection(10, 900)).toBe(-1);
  });

  it('ignores a small, slow drag so a tap or a wobble changes nothing', () => {
    expect(swipeDirection(-20, -100)).toBe(0);
    expect(swipeDirection(20, 100)).toBe(0);
    expect(swipeDirection(0, 0)).toBe(0);
  });
});

describe('one swipe, one track', () => {
  it('lets a gesture through once and refuses repeats inside the window', () => {
    let now = 1000;
    const guard = createSwipeGuard(600, () => now);
    expect(guard.tryAcquire()).toBe(true);
    // A duplicate end event for the same gesture, 30ms later.
    now += 30;
    expect(guard.tryAcquire()).toBe(false);
    // A fast second swipe during the slide-out.
    now += 200;
    expect(guard.tryAcquire()).toBe(false);
    // Once the transition has settled, swiping works again.
    now += 500;
    expect(guard.tryAcquire()).toBe(true);
  });

  it('reports whether a transition is holding it and can release early', () => {
    let now = 0;
    const guard = createSwipeGuard(600, () => now);
    expect(guard.isHeld()).toBe(false);
    guard.tryAcquire();
    expect(guard.isHeld()).toBe(true);
    guard.release();
    expect(guard.isHeld()).toBe(false);
    expect(guard.tryAcquire()).toBe(true);
  });
});
