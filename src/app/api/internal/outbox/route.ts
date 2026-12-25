import {createHash, timingSafeEqual} from 'node:crypto';
import {connection, NextResponse} from 'next/server';
import {createResendSender} from '@/lib/email/resend';
import {env} from '@/lib/env';
import {processBatch} from '@/server/services/outbox';

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifyCronAuth(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false;
  const expectedHeader = `Bearer ${expectedSecret}`;
  return timingSafeEqual(digest(authHeader), digest(expectedHeader));
}

export async function POST(request: Request) {
  await connection();

  const cronSecret = env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({error: 'Internal endpoint belum dikonfigurasi'}, {status: 500});
  }

  if (!verifyCronAuth(request.headers.get('authorization'), cronSecret)) {
    return NextResponse.json({error: 'Unauthorized'}, {status: 401});
  }

  const sender = createResendSender();
  const result = await processBatch(sender);
  return NextResponse.json({ok: true, ...result});
}
