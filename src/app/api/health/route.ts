import {sql} from 'drizzle-orm';
import {NextResponse} from 'next/server';
import {db} from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET() {
  const started = Date.now();
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({status: 'ok', db: 'up', latencyMs: Date.now() - started});
  } catch {
    return NextResponse.json({status: 'error', db: 'down'}, {status: 503});
  }
}
