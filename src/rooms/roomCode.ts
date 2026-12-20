/** No I, O, 0 or 1: a code read aloud or typed must not be ambiguous. */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const ROOM_CODE_LENGTH = 4;

export function generateRoomCode(random: () => number = Math.random): string {
  let code = '';
  for (let index = 0; index < ROOM_CODE_LENGTH; index++) {
    const pick = Math.floor(random() * ALPHABET.length);
    code += ALPHABET[Math.min(ALPHABET.length - 1, Math.max(0, pick))];
  }
  return code;
}

/** Uppercase, drop spaces and dashes, then accept only a real code. */
export function normalizeRoomCode(input: string): string | null {
  const cleaned = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (cleaned.length !== ROOM_CODE_LENGTH) return null;
  for (const char of cleaned) if (!ALPHABET.includes(char)) return null;
  return cleaned;
}

export function formatRoomCode(code: string): string {
  return normalizeRoomCode(code) ?? code.toUpperCase();
}

/** A token that keeps a port scanner out of the room. */
export function generateRoomToken(random: () => number = Math.random): string {
  let token = '';
  for (let index = 0; index < 12; index++) {
    token += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(random() * ALPHABET.length))];
  }
  return token.toLowerCase();
}
