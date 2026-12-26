import {describe, it, expect} from 'vitest';
import {generateRegistrationCode, generateTicketCode, REGISTRATION_CODE, TICKET_CODE} from '@/lib/codes';

describe('format kode', () => {
  it('kode registrasi hasil generator lolos regex, dan sebaliknya untuk sampah', () => {
    for (let i = 0; i < 200; i++) {
      expect(REGISTRATION_CODE.test(generateRegistrationCode())).toBe(true);
    }
    expect(REGISTRATION_CODE.test('R-ABCDEFGHJ')).toBe(false); // kurang panjang
    expect(REGISTRATION_CODE.test('R-ABCDEFGHJ0')).toBe(false); // ada karakter terlarang (0)
    expect(REGISTRATION_CODE.test('T-ABCDEFGHJKMN')).toBe(false); // prefiks salah
    expect(REGISTRATION_CODE.test('r-abcdefghjk')).toBe(false); // huruf kecil
  });

  it('kode tiket hasil generator lolos regex', () => {
    for (let i = 0; i < 200; i++) {
      expect(TICKET_CODE.test(generateTicketCode())).toBe(true);
    }
    expect(TICKET_CODE.test('T-ABCDEFGHJKM')).toBe(false); // kurang panjang
  });
});
