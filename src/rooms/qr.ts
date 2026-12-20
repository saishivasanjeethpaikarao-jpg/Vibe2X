import qrcode from 'qrcode-generator';

import { buildInvite, RoomInvite } from './invite';

/**
 * The QR a guest scans.
 *
 * The payload is literally the same string the share sheet sends, so the two
 * ways in cannot drift: whatever the QR encodes, a tapped link carries too.
 * Error correction is M, which survives a phone camera at an angle without
 * making the code too dense to scan across a room.
 */
export type QrMatrix = {
  text: string;
  size: number;
  /** Row-major, true where the module is dark. */
  modules: boolean[];
};

export function invitePayload(invite: RoomInvite): string {
  return buildInvite(invite);
}

export function encodeQr(text: string): QrMatrix {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();

  const size = code.getModuleCount();
  const modules: boolean[] = new Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      modules[row * size + column] = code.isDark(row, column);
    }
  }
  return { text, size, modules };
}

export function inviteQr(invite: RoomInvite): QrMatrix {
  return encodeQr(invitePayload(invite));
}

/**
 * One SVG path for the whole code.
 *
 * A rectangle per module would be a thousand nodes for a room invite; a single
 * path is one node and draws at the same speed.
 */
export function qrPath(matrix: QrMatrix, moduleSize: number): string {
  const parts: string[] = [];
  for (let row = 0; row < matrix.size; row++) {
    for (let column = 0; column < matrix.size; column++) {
      if (!matrix.modules[row * matrix.size + column]) continue;
      const x = column * moduleSize;
      const y = row * moduleSize;
      parts.push(`M${x} ${y}h${moduleSize}v${moduleSize}h-${moduleSize}z`);
    }
  }
  return parts.join('');
}
