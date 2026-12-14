import {randomInt} from 'node:crypto';

// Tanpa karakter yang mirip (I, L, O, 0, 1) supaya mudah dibaca dan diketik.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode(length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export const generateRegistrationCode = () => `R-${randomCode(10)}`;
export const generateTicketCode = () => `T-${randomCode(12)}`;
