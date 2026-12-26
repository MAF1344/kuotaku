import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq, sql} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {events, registrations, waitlistEntries} from '@/db/schema';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration, createWaitlistEntry} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const minutesAhead = (m: number) => new Date(Date.now() + m * 60_000);

const statusOf = async (id: string) => (await db.select({s: registrations.status}).from(registrations).where(eq(registrations.id, id)))[0].s;
const countOf = async (id: string) => (await db.select({c: events.reservedCount}).from(events).where(eq(events.id, id)))[0].c;

async function runRelease(limit?: number) {
  const rows = limit === undefined ? await db.execute<{n: number}>(sql`SELECT release_expired_reservations() AS n`) : await db.execute<{n: number}>(sql`SELECT release_expired_reservations(${limit}) AS n`);
  return rows[0].n;
}

async function paidEvent(quota: number, reservedCount: number) {
  const org = await createOrg();
  return createEvent(org.id, {price: 50000, quota, reservedCount});
}

describe('release_expired_reservations()', () => {
  it('hanya melepas pending_payment yang sudah lewat batas waktu', async () => {
    const event = await paidEvent(10, 4);
    const expiredA = await createRegistration(event, {reservedUntil: minutesAgo(10)});
    const expiredB = await createRegistration(event, {reservedUntil: minutesAgo(1)});
    const live = await createRegistration(event, {reservedUntil: minutesAhead(10)});
    const confirmed = await createRegistration(event, {status: 'confirmed', reservedUntil: null});

    expect(await runRelease()).toBe(2);

    expect(await statusOf(expiredA.id)).toBe('expired');
    expect(await statusOf(expiredB.id)).toBe('expired');
    expect(await statusOf(live.id)).toBe('pending_payment');
    expect(await statusOf(confirmed.id)).toBe('confirmed');
    expect(await countOf(event.id)).toBe(2);
  });

  it('idempoten: panggilan kedua tidak melepas apa-apa dan counter tidak bergeser', async () => {
    const event = await paidEvent(5, 2);
    await createRegistration(event, {reservedUntil: minutesAgo(5)});
    await createRegistration(event, {reservedUntil: minutesAgo(3)});

    expect(await runRelease()).toBe(2);
    expect(await runRelease()).toBe(0);
    expect(await countOf(event.id)).toBe(0);
  });

  it('4 pemanggilan paralel → tiap reservasi dilepas tepat sekali', async () => {
    const event = await paidEvent(6, 6);
    const regs = [];
    for (let i = 0; i < 6; i++) regs.push(await createRegistration(event, {reservedUntil: minutesAgo(5 + i)}));

    const results = await Promise.all([runRelease(), runRelease(), runRelease(), runRelease()]);

    expect(results.reduce((a, b) => a + b, 0)).toBe(6);
    for (const r of regs) expect(await statusOf(r.id)).toBe('expired');
    expect(await countOf(event.id)).toBe(0);
  });

  it('p_limit membatasi batch dan mendahulukan yang paling lama kedaluwarsa', async () => {
    const event = await paidEvent(5, 3);
    const oldest = await createRegistration(event, {reservedUntil: minutesAgo(30)});
    const middle = await createRegistration(event, {reservedUntil: minutesAgo(20)});
    const newest = await createRegistration(event, {reservedUntil: minutesAgo(10)});

    expect(await runRelease(2)).toBe(2);

    expect(await statusOf(oldest.id)).toBe('expired');
    expect(await statusOf(middle.id)).toBe('expired');
    expect(await statusOf(newest.id)).toBe('pending_payment');
    expect(await countOf(event.id)).toBe(1);
  });

  it('kursi dari reservasi kedaluwarsa langsung ditawarkan ke antrean terdepan', async () => {
    const event = await paidEvent(1, 1);
    await createRegistration(event, {reservedUntil: minutesAgo(5)});
    const entry = await createWaitlistEntry(event, {name: 'Antre 1', email: 'antre1@test.dev'});

    expect(await runRelease()).toBe(1);

    const [after] = await db.select().from(waitlistEntries).where(eq(waitlistEntries.id, entry.id));
    expect(after.status).toBe('promoted');
    expect(await countOf(event.id)).toBe(1);
  });

  it('satu item yang gagal tidak menghentikan batch', async () => {
    const event = await paidEvent(5, 2);
    const boom = await createRegistration(event, {email: 'boom@test.dev', reservedUntil: minutesAgo(20)});
    const fine = await createRegistration(event, {reservedUntil: minutesAgo(10)});

    // Pemicu sementara: update registrasi boom@ menjadi 'expired' selalu error.
    await db.execute(sql`
      CREATE FUNCTION test_boom() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'boom'; END;
      $$`);
    await db.execute(sql`
      CREATE TRIGGER test_boom_trg BEFORE UPDATE ON registrations
      FOR EACH ROW WHEN (NEW.email = 'boom@test.dev' AND NEW.status = 'expired')
      EXECUTE FUNCTION test_boom()`);
    try {
      expect(await runRelease()).toBe(1);
    } finally {
      await db.execute(sql`DROP TRIGGER IF EXISTS test_boom_trg ON registrations`);
      await db.execute(sql`DROP FUNCTION IF EXISTS test_boom()`);
    }

    expect(await statusOf(boom.id)).toBe('pending_payment'); // tetap menunggu putaran berikutnya
    expect(await statusOf(fine.id)).toBe('expired');
    expect(await countOf(event.id)).toBe(1);
  });
});
