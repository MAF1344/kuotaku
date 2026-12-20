import {createHash, timingSafeEqual} from 'node:crypto';

type SignatureFields = {orderId: string; statusCode: string; grossAmount: string};

/** SHA512(order_id + status_code + gross_amount + secret). Semua string persis seperti diterima. */
export function computeSignature({orderId, statusCode, grossAmount}: SignatureFields, secret: string): string {
  return createHash('sha512').update(`${orderId}${statusCode}${grossAmount}${secret}`).digest('hex');
}

export function isValidSignature(input: SignatureFields & {signatureKey: string}, secret: string): boolean {
  // SHA-512 = 128 karakter hex. Panjang lain ditolak dulu karena timingSafeEqual melempar error jika panjang beda.
  if (!/^[0-9a-f]{128}$/i.test(input.signatureKey)) return false;
  const expected = Buffer.from(computeSignature(input, secret), 'hex');
  const received = Buffer.from(input.signatureKey, 'hex');
  return timingSafeEqual(expected, received);
}
