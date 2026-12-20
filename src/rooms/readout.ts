import { MemberStatus, RoomLink } from './types';

/**
 * The readout, as numbers rather than adjectives.
 *
 * Everything here is formatting and judgement applied to a measurement that
 * already happened on a device. Nothing invents a value: a missing measurement
 * renders as a dash, not as a zero.
 */
export type Verdict = 'good' | 'warn' | 'bad' | 'unknown';

export function verdictForNet(netMs: number | null): Verdict {
  if (netMs === null || !Number.isFinite(netMs)) return 'unknown';
  const magnitude = Math.abs(netMs);
  if (magnitude <= 15) return 'good';
  if (magnitude <= 40) return 'warn';
  return 'bad';
}

export function verdictForClock(uncertaintyMs: number | null): Verdict {
  if (uncertaintyMs === null || !Number.isFinite(uncertaintyMs)) return 'unknown';
  if (uncertaintyMs <= 5) return 'good';
  if (uncertaintyMs <= 15) return 'warn';
  return 'bad';
}

/** "+12 ms", "-8 ms", "0 ms", or a dash when there is nothing to show. */
export function formatMs(value: number | null, options: { signed?: boolean } = {}): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value);
  const sign = options.signed && rounded > 0 ? '+' : '';
  return `${sign}${rounded} ms`;
}

export function formatClock(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `±${Math.round(value)} ms`;
}

export function formatLink(link: RoomLink): string {
  if (link === 'wifi') return 'Wi-Fi';
  if (link === 'cellular') return 'Mobile data';
  if (link === 'none') return 'Offline';
  return 'Unknown';
}

/** The net figure: what the speakers actually do, not what the app asked for. */
export function netOffset(status: Pick<MemberStatus, 'measuredOffsetMs' | 'trimMs'> | null): number | null {
  if (!status) return null;
  if (!Number.isFinite(status.measuredOffsetMs)) return null;
  return status.measuredOffsetMs - status.trimMs;
}

export type ReportRow = {
  name: string;
  role: 'host' | 'guest';
  clockMs: number | null;
  playMs: number | null;
  trimMs: number | null;
  netMs: number | null;
  stalls: number | null;
  link: RoomLink;
  phase: string;
};

export type ReportInput = {
  code: string;
  roomName: string;
  hostName: string;
  trackTitle: string | null;
  device: string;
  appVersion: string;
  rows: ReportRow[];
  at?: Date;
};

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + ' '.repeat(width - value.length);
}

/**
 * The shareable report.
 *
 * Plain text, aligned, no emoji: it is meant to be pasted into a chat or read
 * off a screenshot, and it has to be the same numbers the screen shows.
 */
export function buildReportText(input: ReportInput): string {
  const at = input.at ?? new Date();
  const lines: string[] = [];
  lines.push(`Vibe2X room ${input.code} — ${input.roomName}`);
  lines.push(`Host: ${input.hostName}`);
  if (input.trackTitle) lines.push(`Track: ${input.trackTitle}`);
  lines.push(`Device: ${input.device}`);
  lines.push(`Build: ${input.appVersion}`);
  lines.push(`At: ${at.toISOString()}`);
  lines.push('');
  lines.push(`${pad('DEVICE', 16)}${pad('ROLE', 7)}${pad('CLOCK', 9)}${pad('PLAY', 9)}${pad('TRIM', 8)}${pad('NET', 8)}${pad('STALLS', 8)}LINK`);
  for (const row of input.rows) {
    lines.push(
      pad(row.name.slice(0, 15), 16) +
      pad(row.role, 7) +
      pad(formatClock(row.clockMs), 9) +
      pad(formatMs(row.playMs, { signed: true }), 9) +
      pad(formatMs(row.trimMs, { signed: true }), 8) +
      pad(formatMs(row.netMs, { signed: true }), 8) +
      pad(String(row.stalls ?? '—'), 8) +
      formatLink(row.link)
    );
  }
  lines.push('');
  lines.push('PLAY is measured position minus the room timeline. NET is PLAY minus the speaker trim.');
  lines.push('A green row is within 15 ms. This report is measured on each device, not estimated.');
  return lines.join('\n');
}
