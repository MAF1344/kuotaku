import {NextResponse} from 'next/server';
import {z} from 'zod';
import {AppError} from '@/lib/errors';
import {errorResponse} from '@/lib/http';
import {startPayment} from '@/server/services/payments';

const bodySchema = z.object({code: z.string()});

export async function POST(request: Request) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // bukan JSON valid → ditolak sebagai VALIDATION di bawah
  }

  try {
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) throw new AppError('VALIDATION', 'Kode registrasi wajib diisi.');

    const {token, redirectUrl} = await startPayment(parsed.data.code);
    return NextResponse.json({token, redirectUrl});
  } catch (err) {
    return errorResponse(err);
  }
}
