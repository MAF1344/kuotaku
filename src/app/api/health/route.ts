import {sql} from 'drizzle-orm';
import {connection, NextResponse} from 'next/server';
import {db} from '@/db/client';

export async function GET() {
  // Tandai route ini sebagai request-time (tidak di-prerender saat build)
  await connection();

  const started = Date.now();
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({status: 'ok', db: 'up', latencyMs: Date.now() - started});
  } catch {
    return NextResponse.json({status: 'error', db: 'down'}, {status: 503});
  }
}
