import {and, count, eq, inArray, lte, sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '@/db/client';
import {isUniqueViolation} from '@/db/errors';
import {events, registrations, waitlistEntries} from '@/db/schema';
import {AppError} from '@/lib/errors';
import {parseInput} from '@/lib/validation';

const joinSchema = z.object({
  eventId: z.uuid(),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email()),
});

/** Masuk antrean saat kuota penuh. Mengembalikan urutan ke-berapa (rank) di antrean. */
export async function joinWaitlist(input: unknown) {
  const data = parseInput(joinSchema, input);

  const [ev] = await db.select({id: events.id, orgId: events.orgId, status: events.status, quota: events.quota, reservedCount: events.reservedCount}).from(events).where(eq(events.id, data.eventId)).limit(1);

  if (!ev || ev.status === 'draft') throw new AppError('NOT_FOUND', 'Event tidak ditemukan');
  if (ev.status === 'closed') throw new AppError('CONFLICT', 'Pendaftaran sudah ditutup');
  if (ev.reservedCount < ev.quota) {
    throw new AppError('CONFLICT', 'Masih ada kursi tersedia, silakan daftar langsung');
  }

  const [active] = await db
    .select({id: registrations.id})
    .from(registrations)
    .where(and(eq(registrations.eventId, ev.id), sql`lower(${registrations.email}) = ${data.email}`, inArray(registrations.status, ['pending_payment', 'confirmed'])))
    .limit(1);
  if (active) throw new AppError('CONFLICT', 'Email ini sudah terdaftar di event tersebut');

  try {
    const [entry] = await db.insert(waitlistEntries).values({orgId: ev.orgId, eventId: ev.id, name: data.name, email: data.email}).returning({position: waitlistEntries.position});

    const [{rank}] = await db
      .select({rank: count()})
      .from(waitlistEntries)
      .where(and(eq(waitlistEntries.eventId, ev.id), eq(waitlistEntries.status, 'waiting'), lte(waitlistEntries.position, entry.position)));
    return {rank};
  } catch (err) {
    if (isUniqueViolation(err, 'waitlist_event_email_waiting_uq')) {
      throw new AppError('CONFLICT', 'Email ini sudah ada di waiting list');
    }
    throw err;
  }
}
