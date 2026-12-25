import {and, eq, isNull, sql} from 'drizzle-orm';
import {db, type Tx} from '@/db/client';
import {events, organizations, registrations, outboxEmails, tickets} from '@/db/schema';
import {generateTicketCode, TICKET_CODE} from '@/lib/codes';
import {AppError} from '@/lib/errors';
import {authorize} from '../authz';
import type {Ctx} from '../context';

type RegistrationRef = {id: string; eventId: string; code: string; name: string; email: string};

/**
 * Terbitkan tiket + antrekan email tiket, idempoten. Harus dipanggil di dalam transaksi pemanggil,
 * supaya "tiket ada tapi email hilang" (atau sebaliknya) tidak mungkin terjadi.
 * Dipakai bersama oleh event gratis (registerForEvent) dan event berbayar (webhook, Langkah 6.2).
 */
export async function issueTicket(tx: Tx, reg: RegistrationRef): Promise<{created: boolean; ticketCode?: string}> {
  // Target conflict dibatasi ke registration_id: bentrok kode tiket (hampir mustahil) harus gagal keras, bukan ditelan.
  const [ticket] = await tx.insert(tickets).values({registrationId: reg.id, code: generateTicketCode()}).onConflictDoNothing({target: tickets.registrationId}).returning({code: tickets.code});

  if (!ticket) return {created: false}; // sudah pernah diterbitkan

  const [ev] = await tx.select({title: events.title, startsAt: events.startsAt, venue: events.venue}).from(events).where(eq(events.id, reg.eventId));
  if (!ev) throw new Error(`Event ${reg.eventId} tidak ditemukan saat menerbitkan tiket`);

  await tx
    .insert(outboxEmails)
    .values({
      dedupeKey: `ticket:${reg.id}`,
      toEmail: reg.email,
      template: 'ticket',
      payload: {
        name: reg.name,
        registrationCode: reg.code,
        ticketCode: ticket.code,
        eventTitle: ev.title,
        startsAt: ev.startsAt.toISOString(),
        venue: ev.venue,
      },
    })
    .onConflictDoNothing({target: outboxEmails.dedupeKey});

  return {created: true, ticketCode: ticket.code};
}

/**
 * Detail tiket publik (tanpa login): kode tiket adalah bearer token.
 * Tidak pernah mengembalikan email peserta. Hanya registrasi `confirmed`.
 */
export async function getTicketByCode(code: string) {
  if (!TICKET_CODE.test(code)) throw new AppError('NOT_FOUND', 'Tiket tidak ditemukan');

  const [row] = await db
    .select({
      code: tickets.code,
      issuedAt: tickets.issuedAt,
      checkedInAt: tickets.checkedInAt,
      attendeeName: registrations.name,
      registrationCode: registrations.code,
      eventTitle: events.title,
      startsAt: events.startsAt,
      venue: events.venue,
      eventSlug: events.slug,
      orgName: organizations.name,
      orgSlug: organizations.slug,
    })
    .from(tickets)
    .innerJoin(registrations, eq(registrations.id, tickets.registrationId))
    .innerJoin(events, eq(events.id, registrations.eventId))
    .innerJoin(organizations, eq(organizations.id, events.orgId))
    .where(and(eq(tickets.code, code), eq(registrations.status, 'confirmed')))
    .limit(1);

  if (!row) throw new AppError('NOT_FOUND', 'Tiket tidak ditemukan');
  return row;
}

export type CheckinResult = {
  result: 'checked_in' | 'already_checked_in';
  ticketCode: string;
  attendeeName: string;
  eventTitle: string;
  checkedInAt: Date;
};

/**
 * Check-in tiket oleh staf/admin/owner (idempoten).
 * Resource dimuat dulu agar `authorize()` memakai `orgId` milik event (anti-IDOR).
 */
export async function checkinTicket(ctx: Ctx, rawCode: string): Promise<CheckinResult> {
  const code = rawCode.trim().toUpperCase();
  if (!TICKET_CODE.test(code)) {
    throw new AppError('NOT_FOUND', 'Tiket tidak ditemukan');
  }

  const [row] = await db
    .select({
      id: tickets.id,
      code: tickets.code,
      checkedInAt: tickets.checkedInAt,
      attendeeName: registrations.name,
      registrationStatus: registrations.status,
      eventTitle: events.title,
      orgId: events.orgId,
    })
    .from(tickets)
    .innerJoin(registrations, eq(registrations.id, tickets.registrationId))
    .innerJoin(events, eq(events.id, registrations.eventId))
    .where(eq(tickets.code, code))
    .limit(1);

  if (!row) throw new AppError('NOT_FOUND', 'Tiket tidak ditemukan');

  await authorize(ctx, row.orgId, 'ticket:checkin');

  if (row.registrationStatus !== 'confirmed') {
    throw new AppError('CONFLICT', 'Hanya tiket dari registrasi terkonfirmasi yang dapat check-in');
  }

  const [updated] = await db
    .update(tickets)
    .set({checkedInAt: sql`now()`, checkedInBy: ctx.user!.id})
    .where(and(eq(tickets.id, row.id), isNull(tickets.checkedInAt)))
    .returning({checkedInAt: tickets.checkedInAt});

  if (updated?.checkedInAt) {
    return {
      result: 'checked_in',
      ticketCode: row.code,
      attendeeName: row.attendeeName,
      eventTitle: row.eventTitle,
      checkedInAt: updated.checkedInAt,
    };
  }

  const [current] = await db.select({checkedInAt: tickets.checkedInAt}).from(tickets).where(eq(tickets.id, row.id)).limit(1);
  if (!current?.checkedInAt) {
    throw new Error(`Status check-in tiket ${row.code} tidak konsisten`);
  }

  return {
    result: 'already_checked_in',
    ticketCode: row.code,
    attendeeName: row.attendeeName,
    eventTitle: row.eventTitle,
    checkedInAt: current.checkedInAt,
  };
}
