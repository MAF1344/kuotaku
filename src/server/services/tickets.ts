import {eq} from 'drizzle-orm';
import type {Tx} from '@/db/client';
import {events, outboxEmails, tickets} from '@/db/schema';
import {generateTicketCode} from '@/lib/codes';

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
