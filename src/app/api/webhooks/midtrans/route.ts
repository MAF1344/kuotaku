import {NextResponse} from 'next/server';
import {errorResponse} from '@/lib/http';
import {handleMidtransNotification} from '@/server/services/webhook';

export async function POST(request: Request) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // bukan JSON valid → ditolak sebagai VALIDATION oleh service
  }

  try {
    await handleMidtransNotification(body);
    return NextResponse.json({ok: true});
  } catch (err) {
    return errorResponse(err); // AppError → 4xx; error lain dilempar ulang → 500 → Midtrans mengulang
  }
}
