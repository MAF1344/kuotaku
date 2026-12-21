import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {asc, eq, sql} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {events, outboxEmails, registrations, waitlistEntries} from '@/db/schema';
import {REGISTRATION_CODE, TICKET_CODE} from '@/lib/codes';
import {releaseRegistration} from '@/server/services/release';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration, createWaitlistEntry} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

/** Event berbayar penuh: `quota` registrasi pending_payment memenuhi kuota. */
async function fullEvent(quota: number, overrides: Partial<typeof events.$inferInsert> = {}) {
  const org = await createOrg();
  const event = await createEvent(org.id, {price: 50000, quota, reservedCount: quota, ...overrides});
  const regs = [];
  for (let i = 0; i < quota; i++) regs.push(await createRegistration(event));
  return {event, regs};
}

/** Antrean dibuat berurutan supaya position pasti 1, 2, 3, ... */
async function joinQueue(event: {id: string; orgId: string}, n: number) {
  const entries = [];
  for (let i = 1; i <= n; i++) {
    entries.push(await createWaitlistEntry(event, {name: `Antre ${i}`, email: `antre${i}@test.dev`}));
  }
  return entries;
}

const release = (id: string) => db.transaction((tx) => releaseRegistration(tx, id, 'expired'));
const entryOf = async (id: string) => (await db.select().from(waitlistEntries).where(eq(waitlistEntries.id, id)))[0];
const countOf = async (id: string) => (await db.select({c: events.reservedCount}).from(events).where(eq(events.id, id)))[0].c;

async function promote(eventId: string) {
  const rows = await db.execute<{n: number}>(sql`SELECT promote_waitlist(${eventId}::uuid) AS n`);
  return rows[0].n;
}

describe('promote_waitlist()', () => {
  it('kursi lepas → antrean terdepan ditawari, yang lain tetap menunggu', async () => {
    const {event, regs} = await fullEvent(2);
    const [a1, a2, a3] = await joinQueue(event, 3);

    await release(regs[0].id);

    const promoted = await entryOf(a1.id);
    expect(promoted.status).toBe('promoted');
    expect(promoted.promotedAt).not.toBeNull();
    expect((await entryOf(a2.id)).status).toBe('waiting');
    expect((await entryOf(a3.id)).status).toBe('waiting');

    const [offer] = await db.select().from(registrations).where(eq(registrations.id, promoted.registrationId!));
    expect(offer).toMatchObject({status: 'pending_payment', source: 'waitlist', email: a1.email});
    expect(offer.code).toMatch(REGISTRATION_CODE);
    expect(offer.reservedUntil!.getTime()).toBeGreaterThan(Date.now());
    expect(await countOf(event.id)).toBe(2); // kursi langsung berpindah tangan

    const mails = await db.select().from(outboxEmails);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({template: 'waitlist_offer', toEmail: a1.email, dedupeKey: `waitlist_offer:${offer.id}`});
    expect((mails[0].payload as {registrationCode: string}).registrationCode).toBe(offer.code);
  });

  it('dua kursi lepas → dua antrean pertama, sesuai urutan', async () => {
    const {event, regs} = await fullEvent(2);
    const [a1, a2, a3] = await joinQueue(event, 3);

    await release(regs[0].id);
    await release(regs[1].id);

    expect((await entryOf(a1.id)).status).toBe('promoted');
    expect((await entryOf(a2.id)).status).toBe('promoted');
    expect((await entryOf(a3.id)).status).toBe('waiting');
    expect(await db.select().from(outboxEmails)).toHaveLength(2);
  });

  it('email antrean yang sudah punya registrasi aktif dibatalkan, berikutnya dipromosikan', async () => {
    const {event, regs} = await fullEvent(2);
    await createRegistration(event, {email: 'antre1@test.dev', status: 'confirmed', reservedUntil: null});
    const [a1, a2] = await joinQueue(event, 2);

    await release(regs[0].id);

    expect((await entryOf(a1.id)).status).toBe('cancelled');
    expect((await entryOf(a2.id)).status).toBe('promoted');
    expect(await countOf(event.id)).toBe(2);
  });

  it('tidak ada kursi kosong → tidak ada yang dipromosikan', async () => {
    const {event} = await fullEvent(1);
    const [a1] = await joinQueue(event, 1);

    expect(await promote(event.id)).toBe(0);
    expect((await entryOf(a1.id)).status).toBe('waiting');
  });

  it('event closed tidak mempromosikan antrean', async () => {
    const {event, regs} = await fullEvent(1);
    const [a1] = await joinQueue(event, 1);
    await db.update(events).set({status: 'closed'}).where(eq(events.id, event.id));

    await release(regs[0].id);

    expect((await entryOf(a1.id)).status).toBe('waiting');
    expect(await countOf(event.id)).toBe(0);
  });

  it('event gratis tidak mempromosikan antrean', async () => {
    const org = await createOrg();
    const event = await createEvent(org.id, {price: 0, quota: 1, reservedCount: 0});
    const [a1] = await joinQueue(event, 1);

    expect(await promote(event.id)).toBe(0);
    expect((await entryOf(a1.id)).status).toBe('waiting');
  });

  it('5 pelepasan paralel → 5 antrean pertama dipromosikan sesuai urutan, tanpa duplikat', async () => {
    const {event, regs} = await fullEvent(5);
    await joinQueue(event, 8);

    await Promise.all(regs.map((r) => release(r.id)));

    const queue = await db.select().from(waitlistEntries).orderBy(asc(waitlistEntries.position));
    expect(queue.map((e) => e.status)).toEqual([...Array(5).fill('promoted'), ...Array(3).fill('waiting')]);
    const offers = (await db.select().from(registrations)).filter((r) => r.source === 'waitlist');
    expect(offers).toHaveLength(5);
    expect(new Set(offers.map((o) => o.email)).size).toBe(5);
    expect(await countOf(event.id)).toBe(5);
    expect(await db.select().from(outboxEmails)).toHaveLength(5);
  });

  it('tawaran yang tidak dibayar dilepas → kursi diteruskan ke antrean berikutnya', async () => {
    const {event, regs} = await fullEvent(1);
    const [a1, a2] = await joinQueue(event, 2);

    await release(regs[0].id); // a1 ditawari
    const offer1 = await entryOf(a1.id);
    await release(offer1.registrationId!); // a1 tidak membayar → a2 ditawari

    expect((await entryOf(a2.id)).status).toBe('promoted');
    const [expired] = await db.select().from(registrations).where(eq(registrations.id, offer1.registrationId!));
    expect(expired.status).toBe('expired');
    expect(await countOf(event.id)).toBe(1);
  });

  it('generate_code() sama dengan format TypeScript dan tidak berulang', async () => {
    const reg = await db.execute<{code: string}>(sql`SELECT generate_code('R-', 10) AS code FROM generate_series(1, 200)`);
    const codes = reg.map((r) => r.code);
    expect(codes.every((c) => REGISTRATION_CODE.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(200);

    const [ticket] = await db.execute<{code: string}>(sql`SELECT generate_code('T-', 12) AS code`);
    expect(ticket.code).toMatch(TICKET_CODE);
  });
});
