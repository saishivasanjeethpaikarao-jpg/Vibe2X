/**
 * One date format for the whole app.
 *
 * The phone may be set to anything, but the app is written for someone in
 * India: day first, twelve-hour clock, no seconds. Formatting through this
 * module keeps that in one place instead of drifting per screen.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (value: number) => `${value}`.padStart(2, '0');

function startOfDay(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** 9:05 AM, 10:05 PM. No seconds, no locale surprises. */
export function formatClock(ms: number): string {
  const date = new Date(ms);
  const hours24 = date.getHours();
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const suffix = hours24 < 12 ? 'AM' : 'PM';
  return `${hours12}:${pad(date.getMinutes())} ${suffix}`;
}

/** 18/12/2026. */
export function formatDate(ms: number): string {
  const date = new Date(ms);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/** 18 Dec 2026, for places where the numeric form reads too coldly. */
export function formatDateLong(ms: number): string {
  const date = new Date(ms);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/**
 * "Today, 10:05 AM", "Yesterday, 9:40 PM", "16/12/2026, 8:12 AM".
 * Relative only where it is unambiguous.
 */
export function formatWhen(ms: number, now: number = Date.now()): string {
  const day = startOfDay(ms);
  const today = startOfDay(now);
  const clock = formatClock(ms);
  if (day === today) return `Today, ${clock}`;
  if (today - day === 24 * 60 * 60 * 1000) return `Yesterday, ${clock}`;
  return `${formatDate(ms)}, ${clock}`;
}
