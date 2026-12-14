import {NextResponse} from 'next/server';
import {errorResponse} from '@/lib/http';
import {registerForEvent} from '@/server/services/registrations';

export async function POST(request: Request) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // body bukan JSON valid → dibiarkan null, ditolak sebagai VALIDATION oleh service
  }

  try {
    const reg = await registerForEvent(body);
    return NextResponse.json({code: reg.code, status: reg.status, reservedUntil: reg.reservedUntil}, {status: 201});
  } catch (err) {
    return errorResponse(err);
  }
}
