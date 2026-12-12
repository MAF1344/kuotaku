import {and, desc, eq} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '@/db/client';
import {registrationStatus, registrations, tickets} from '@/db/schema';
import {toCsv} from '@/lib/csv';
import {toWibInput} from '@/lib/datetime';
import {parseInput} from '@/lib/validation';
import {authorize} from '../authz';
import type {Ctx} from '../context';
import {getEvent} from './events';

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
