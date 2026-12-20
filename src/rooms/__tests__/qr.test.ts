import { describe, expect, it } from 'vitest';

import { buildInvite } from '../invite';
import { encodeQr, invitePayload, inviteQr, qrPath } from '../qr';

const invite = {
  code: 'K7M4',
  host: '192.168.43.1',
  port: 47777,
  token: 'abcd1234efgh',
  name: 'Living room',
};

describe('the QR payload', () => {
  it('is the same string the share sheet sends, so the two routes cannot drift', () => {
    expect(invitePayload(invite)).toBe(buildInvite(invite));
    expect(inviteQr(invite).text).toBe(buildInvite(invite));
  });
});

describe('the matrix', () => {
  it('is square, with a size a QR version can actually have', () => {
    const matrix = inviteQr(invite);
    expect(matrix.modules.length).toBe(matrix.size * matrix.size);
    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect((matrix.size - 21) % 4).toBe(0);
  });

  it('has the three finder patterns a scanner locks onto first', () => {
    const { size, modules } = inviteQr(invite);
    const at = (row: number, column: number) => modules[row * size + column];

    // A finder is a 7x7 dark border, a light ring, and a 3x3 dark centre.
    for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]] as const) {
      for (let row = 0; row < 7; row++) {
        for (let column = 0; column < 7; column++) {
          const edge = row === 0 || row === 6 || column === 0 || column === 6;
          const centre = row >= 2 && row <= 4 && column >= 2 && column <= 4;
          expect(at(top + row, left + column)).toBe(edge || centre);
        }
      }
    }
  });

  it('is deterministic for the same room', () => {
    const first = inviteQr(invite);
    const second = inviteQr(invite);
    expect(second.modules).toEqual(first.modules);
  });

  it('changes when the token changes, which is what keeps a stale code out', () => {
    const other = inviteQr({ ...invite, token: 'zzzz1234efgh' });
    const base = inviteQr(invite);
    expect(other.modules).not.toEqual(base.modules);
  });

  it('survives a long room name', () => {
    const matrix = inviteQr({ ...invite, name: 'A room with a rather long name indeed' });
    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect(matrix.modules.some(Boolean)).toBe(true);
  });
});

describe('the drawn path', () => {
  it('has one square per dark module and no light ones', () => {
    const matrix = encodeQr('vibe2x://room?v=1');
    const dark = matrix.modules.filter(Boolean).length;
    const squares = qrPath(matrix, 4).split('M').length - 1;
    expect(squares).toBe(dark);
  });

  it('draws nothing for a matrix with nothing dark', () => {
    expect(qrPath({ text: '', size: 2, modules: [false, false, false, false] }, 4)).toBe('');
  });
});
