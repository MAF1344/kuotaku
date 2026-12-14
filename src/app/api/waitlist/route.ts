import {NextResponse} from 'next/server';
import {errorResponse} from '@/lib/http';
import {joinWaitlist} from '@/server/services/waitlist';

export async function POST(request: Request) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // bukan JSON valid → ditolak sebagai VALIDATION oleh service
  }

  try {
    const {rank} = await joinWaitlist(body);
    return NextResponse.json({rank}, {status: 201});
  } catch (err) {
    return errorResponse(err);
  }
}
