import {describe, expect, it} from 'vitest';
import {computeSignature, isValidSignature} from '@/lib/midtrans/signature';

const fields = {orderId: 'KQ-R-ABCDEFGHJK', statusCode: '200', grossAmount: '50000.00'};
const SECRET = 'test-signature-secret';
const VECTOR = '3a08b5d91e48c224456772e98066c04217a33ecb5df517312b92f1aa9a6f77e06d1c835f9b8a7a2bfddaff6f083b9cd0de493aeac2cb22d7b83cb8b999ec7e74';

describe('signature Midtrans', () => {
  it('cocok dengan vektor SHA-512 yang diketahui', () => {
    expect(computeSignature(fields, SECRET)).toBe(VECTOR);
  });

  it('menerima signature yang benar', () => {
    expect(isValidSignature({...fields, signatureKey: VECTOR}, SECRET)).toBe(true);
  });

  it('menolak jika nominal diubah, termasuk format string-nya', () => {
    expect(isValidSignature({...fields, grossAmount: '5000.00', signatureKey: VECTOR}, SECRET)).toBe(false);
    expect(isValidSignature({...fields, grossAmount: '50000', signatureKey: VECTOR}, SECRET)).toBe(false);
  });

  it('menolak jika kunci rahasia salah', () => {
    expect(isValidSignature({...fields, signatureKey: VECTOR}, 'kunci-lain')).toBe(false);
  });

  it('menolak signature sampah tanpa melempar error', () => {
    for (const bad of ['', 'abc', 'zz'.repeat(64), VECTOR.slice(0, 127), VECTOR + '0']) {
      expect(isValidSignature({...fields, signatureKey: bad}, SECRET)).toBe(false);
    }
  });
});
