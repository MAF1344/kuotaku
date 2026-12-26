import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {tickets} from '@/db/schema';
import {checkinTicket, getTicketByCode, issueTicket} from '@/server/services/tickets';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {addMembership, createEvent, createOrg, createRegistration, createUser, ctxFor} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function setupIssuedTicket(regStatus: 'confirmed' | 'cancelled' = 'confirmed') {
  const org = await createOrg();
  const event = await createEvent(org.id, {price: 50000});
  const reg = await createRegistration(event, {
    status: regStatus,
    reservedUntil: null,
    email: 'rahasia-peserta@test.dev',
  });
  const issued = await db.transaction((tx) => issueTicket(tx, reg));
  if (!issued.ticketCode) throw new Error('Tiket gagal diterbitkan di setup tes');
  return {org, event, reg, ticketCode: issued.ticketCode};
}

describe('getTicketByCode', () => {
  it('mengembalikan detail tiket publik tanpa membocorkan email', async () => {
    const {ticketCode, event} = await setupIssuedTicket('confirmed');
    const ticket = await getTicketByCode(ticketCode);

    expect(ticket.code).toBe(ticketCode);
    expect(ticket.eventTitle).toBe(event.title);
    expect('email' in ticket).toBe(false);
    expect(JSON.stringify(ticket)).not.toContain('rahasia-peserta@test.dev');
  });

  it('menolak kode tidak valid atau registrasi non-confirmed dengan NOT_FOUND', async () => {
    await expectAppError(getTicketByCode('T-INVALID'), 'NOT_FOUND');

    const {ticketCode} = await setupIssuedTicket('cancelled');
    await expectAppError(getTicketByCode(ticketCode), 'NOT_FOUND');
  });
});

describe('checkinTicket', () => {
  it('check-in dua kali berurutan: pertama checked_in, kedua already_checked_in dengan waktu yang sama', async () => {
    const {org, ticketCode} = await setupIssuedTicket();
    const staff = await createUser();
    await addMembership(org.id, staff, 'staff');

    const first = await checkinTicket(ctxFor(staff), ticketCode.toLowerCase());
    const second = await checkinTicket(ctxFor(staff), `  ${ticketCode}  `);

    expect(first.result).toBe('checked_in');
    expect(second.result).toBe('already_checked_in');
    expect(second.checkedInAt.getTime()).toBe(first.checkedInAt.getTime());

    const [row] = await db.select().from(tickets).where(eq(tickets.code, ticketCode));
    expect(row.checkedInBy).toBe(staff.id);
  });

  it('check-in paralel: tepat satu checked_in, sisanya already_checked_in', async () => {
    const {org, ticketCode} = await setupIssuedTicket();
    const admin = await createUser();
    await addMembership(org.id, admin, 'admin');

    const results = await Promise.all(Array.from({length: 8}, () => checkinTicket(ctxFor(admin), ticketCode)));

    expect(results.filter((r) => r.result === 'checked_in')).toHaveLength(1);
    expect(results.filter((r) => r.result === 'already_checked_in')).toHaveLength(7);
    const uniqueTimestamps = new Set(results.map((r) => r.checkedInAt.getTime()));
    expect(uniqueTimestamps.size).toBe(1);
  });

  it('menolak akses dari tenant lain, bukan anggota, dan pengguna belum login', async () => {
    const {ticketCode} = await setupIssuedTicket();
    const otherOrg = await createOrg();
    const otherOwner = await createUser();
    await addMembership(otherOrg.id, otherOwner, 'owner');
    const outsider = await createUser();

    await expectAppError(checkinTicket(ctxFor(null), ticketCode), 'UNAUTHENTICATED');
    await expectAppError(checkinTicket(ctxFor(otherOwner), ticketCode), 'NOT_FOUND');
    await expectAppError(checkinTicket(ctxFor(outsider), ticketCode), 'NOT_FOUND');
  });

  it('menolak check-in tiket dari registrasi non-confirmed', async () => {
    const {org, ticketCode} = await setupIssuedTicket('cancelled');
    const owner = await createUser();
    await addMembership(org.id, owner, 'owner');

    await expectAppError(checkinTicket(ctxFor(owner), ticketCode), 'CONFLICT');
  });
});
