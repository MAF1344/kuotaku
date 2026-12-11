import {sql} from 'drizzle-orm';
import {db} from '@/db/client';
import {env} from '@/lib/env';

/** Kosongkan semua tabel aplikasi. HANYA boleh di DB lokal/CI. */
export async function resetDb() {
  const host = new URL(env.DATABASE_URL).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error(`resetDb ditolak: DATABASE_URL mengarah ke ${host}, bukan DB lokal`);
  }

  await db.execute(sql`
    TRUNCATE organizations, memberships, events, registrations, payments,
             payment_notifications, tickets, waitlist_entries, outbox_emails
    RESTART IDENTITY CASCADE
  `);
  await db.execute(sql`DELETE FROM auth.users WHERE email LIKE '%@test.dev'`);
}
