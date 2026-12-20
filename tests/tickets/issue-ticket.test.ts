import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {outboxEmails, tickets} from '@/db/schema';
import {TICKET_CODE} from '@/lib/codes';
import {registerForEvent} from '@/server/services/registrations';
import {issueTicket} from '@/server/services/tickets';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function confirmedRegistration() {
  const org = await createOrg();
  const event = await createEvent(org.id, {price: 50000});
  return createRegistration(event, {status: 'confirmed', reservedUntil: null});
}

describe('issueTicket', () => {
  it('event gratis: registrasi langsung menghasilkan 1 tiket + 1 email outbox', async () => {
    const org = await createOrg();
    const event = await createEvent(org.id, {price: 0});
    const reg = await registerForEvent({eventId: event.id, name: 'Budi', email: 'budi@test.dev'});

    const [ticket] = await db.select().from(tickets).where(eq(tickets.registrationId, reg.id));
    const mails = await db.select().from(outboxEmails);

    expect(ticket.code).toMatch(TICKET_CODE);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      template: 'ticket',
      toEmail: 'budi@test.dev',
      status: 'pending',
      dedupeKey: `ticket:${reg.id}`,
    });
    expect((mails[0].payload as {ticketCode: string}).ticketCode).toBe(ticket.code);
  });

  it('event berbayar: pendaftaran baru (pending_payment) belum punya tiket maupun email', async () => {
    const org = await createOrg();
    const event = await createEvent(org.id, {price: 50000});
    await registerForEvent({eventId: event.id, name: 'Siti', email: 'siti@test.dev'});

    expect(await db.select().from(tickets)).toHaveLength(0);
    expect(await db.select().from(outboxEmails)).toHaveLength(0);
  });

  it('dipanggil dua kali berurutan: tetap 1 tiket + 1 email', async () => {
    const reg = await confirmedRegistration();

    const first = await db.transaction((tx) => issueTicket(tx, reg));
    const second = await db.transaction((tx) => issueTicket(tx, reg));

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(await db.select().from(tickets)).toHaveLength(1);
    expect(await db.select().from(outboxEmails)).toHaveLength(1);
  });

  it('10 panggilan paralel: tepat 1 yang menerbitkan, 1 tiket + 1 email', async () => {
    const reg = await confirmedRegistration();

    const results = await Promise.all(Array.from({length: 10}, () => db.transaction((tx) => issueTicket(tx, reg))));

    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await db.select().from(tickets)).toHaveLength(1);
    expect(await db.select().from(outboxEmails)).toHaveLength(1);
  });
});
