import {and, desc, eq, lt, sql} from 'drizzle-orm';
import {z} from 'zod';
import {db, type Tx} from '@/db/client';
import {isUniqueViolation} from '@/db/errors';
import {events, organizations, registrationStatus, registrations, tickets} from '@/db/schema';
import {generateRegistrationCode, REGISTRATION_CODE} from '@/lib/codes';
import {toCsv} from '@/lib/csv';
import {toWibInput} from '@/lib/datetime';
import {AppError} from '@/lib/errors';
import {parseInput} from '@/lib/validation';
import {authorize} from '../authz';
import type {Ctx} from '../context';
import {getEvent} from './events';
import {issueTicket} from './tickets';

const filterSchema = z.object({status: z.enum(registrationStatus.enumValues).optional()});

type EventRef = {id: string; orgId: string};

function selectRegistrations(event: EventRef, status?: (typeof registrationStatus.enumValues)[number]) {
  return db
    .select({
      id: registrations.id,
      eventId: registrations.eventId,
      code: registrations.code,
      name: registrations.name,
      email: registrations.email,
      phone: registrations.phone,
      status: registrations.status,
      source: registrations.source,
      createdAt: registrations.createdAt,
      paidAt: registrations.paidAt,
      checkedInAt: tickets.checkedInAt,
    })
    .from(registrations)
    .leftJoin(tickets, eq(tickets.registrationId, registrations.id))
    .where(
      and(
        eq(registrations.eventId, event.id),
        eq(registrations.orgId, event.orgId), // lapis kedua: scope tenant
        status ? eq(registrations.status, status) : undefined,
      ),
    )
    .orderBy(desc(registrations.createdAt));
}

/** Daftar pendaftar satu event. Boleh: owner, admin, staff. */
export async function listRegistrations(ctx: Ctx, eventId: string, filter: unknown = {}) {
  const event = await getEvent(ctx, eventId); // otorisasi registration:read lewat org pemilik event
  const {status} = parseInput(filterSchema, filter);
  return selectRegistrations(event, status);
}

const wib = (d: Date | null) => (d ? toWibInput(d).replace('T', ' ') : '');

/** Ekspor CSV. Hanya owner dan admin. */
export async function exportRegistrationsCsv(ctx: Ctx, eventId: string) {
  const event = await getEvent(ctx, eventId);
  await authorize(ctx, event.orgId, 'registration:export');

  const rows = await selectRegistrations(event);
  const csv = toCsv(
    ['Kode', 'Nama', 'Email', 'Telepon', 'Status', 'Sumber', 'Dibuat (WIB)', 'Dibayar (WIB)', 'Check-in (WIB)'],
    rows.map((r) => [r.code, r.name, r.email, r.phone, r.status, r.source, wib(r.createdAt), wib(r.paidAt), wib(r.checkedInAt)]),
  );
  return {filename: `pendaftar-${event.slug}.csv`, csv};
}

// ---------- Registrasi publik (tanpa login) ----------

const registerSchema = z.object({
  eventId: z.uuid(),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[0-9+\-\s()]*$/, 'Nomor telepon tidak valid')
    .nullish()
    .transform((v) => v || null),
});

/** Reservasi gagal: tentukan penyebabnya supaya pesannya tepat. */
async function diagnoseFailedReservation(tx: Tx, eventId: string): Promise<AppError> {
  const [row] = await tx.select({status: events.status}).from(events).where(eq(events.id, eventId));
  if (!row || row.status === 'draft') return new AppError('NOT_FOUND', 'Event tidak ditemukan');
  if (row.status === 'closed') return new AppError('CONFLICT', 'Pendaftaran sudah ditutup');
  return new AppError('SOLD_OUT', 'Kuota sudah penuh');
}

/**
 * Daftar ke event dan reservasi satu kursi. Inti anti-overselling (klaim C1).
 * Event berbayar → pending_payment + ditahan `hold_minutes`; event gratis → langsung confirmed.
 */
export async function registerForEvent(input: unknown) {
  const data = parseInput(registerSchema, input);

  try {
    return await db.transaction(async (tx) => {
      // 1) Reservasi atomik: satu statement, hanya berhasil jika masih ada kursi.
      const [ev] = await tx
        .update(events)
        .set({reservedCount: sql`${events.reservedCount} + 1`})
        .where(and(eq(events.id, data.eventId), eq(events.status, 'published'), lt(events.reservedCount, events.quota)))
        .returning({id: events.id, orgId: events.orgId, price: events.price, holdMinutes: events.holdMinutes});

      if (!ev) throw await diagnoseFailedReservation(tx, data.eventId);

      // 2) Catat pendaftarnya, di transaksi yang sama.
      const free = ev.price === 0;
      const [registration] = await tx
        .insert(registrations)
        .values({
          orgId: ev.orgId,
          eventId: ev.id,
          code: generateRegistrationCode(),
          name: data.name,
          email: data.email,
          phone: data.phone,
          status: free ? 'confirmed' : 'pending_payment',
          reservedUntil: free ? null : sql`now() + make_interval(mins => ${ev.holdMinutes})`,
          paidAt: free ? sql`now()` : null,
        })
        .returning();

      if (free) await issueTicket(tx, registration);
      return registration;

      return registration;
    });
  } catch (err) {
    // Email sudah punya registrasi aktif. Transaksi sudah di-rollback, jadi +1 di atas ikut batal.
    if (isUniqueViolation(err, 'registrations_event_email_active_uq')) {
      throw new AppError('CONFLICT', 'Email ini sudah terdaftar di event tersebut');
    }
    throw err;
  }
}

/** Status registrasi untuk peserta (tanpa login): kode adalah satu-satunya kunci. Tidak mengembalikan email. */
export async function getRegistrationByCode(code: string) {
  if (!REGISTRATION_CODE.test(code)) throw new AppError('NOT_FOUND');

  const [row] = await db
    .select({
      code: registrations.code,
      name: registrations.name,
      status: registrations.status,
      reservedUntil: registrations.reservedUntil,
      eventTitle: events.title,
      eventSlug: events.slug,
      orgSlug: organizations.slug,
    })
    .from(registrations)
    .innerJoin(events, eq(events.id, registrations.eventId))
    .innerJoin(organizations, eq(organizations.id, registrations.orgId))
    .where(eq(registrations.code, code))
    .limit(1);

  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
