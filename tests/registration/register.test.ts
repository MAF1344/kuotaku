import {eq} from 'drizzle-orm';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {db, queryClient} from '@/db/client';
import {events} from '@/db/schema';
import {registerForEvent} from '@/server/services/registrations';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

const who = (over: Record<string, unknown> = {}) => ({
  name: 'Budi Santoso',
  email: 'budi@contoh.com',
  ...over,
});

async function reservedCountOf(eventId: string) {
  const [row] = await db.select({n: events.reservedCount}).from(events).where(eq(events.id, eventId));
  return row.n;
}

describe('registerForEvent()', () => {
  it('event berbayar → pending_payment dengan batas hold sesuai hold_minutes', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {price: 50_000, holdMinutes: 15});

    const reg = await registerForEvent({eventId: ev.id, ...who()});

    expect(reg.status).toBe('pending_payment');
    expect(reg.code).toMatch(/^R-[A-Z2-9]{10}$/);
    const minutesLeft = (reg.reservedUntil!.getTime() - Date.now()) / 60_000;
    expect(minutesLeft).toBeGreaterThan(14);
    expect(minutesLeft).toBeLessThanOrEqual(15);
    expect(await reservedCountOf(ev.id)).toBe(1);
  });

  it('event gratis → langsung confirmed, tanpa batas hold', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {price: 0});

    const reg = await registerForEvent({eventId: ev.id, ...who()});

    expect(reg.status).toBe('confirmed');
    expect(reg.reservedUntil).toBeNull();
    expect(reg.paidAt).not.toBeNull();
  });

  it('event draft → NOT_FOUND', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {status: 'draft'});
    await expectAppError(registerForEvent({eventId: ev.id, ...who()}), 'NOT_FOUND');
  });

  it('event closed → CONFLICT', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {status: 'closed'});
    await expectAppError(registerForEvent({eventId: ev.id, ...who()}), 'CONFLICT');
  });

  it('kuota habis → SOLD_OUT, counter tidak bertambah', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {quota: 1});

    await registerForEvent({eventId: ev.id, ...who({email: 'a@contoh.com'})});
    await expectAppError(registerForEvent({eventId: ev.id, ...who({email: 'b@contoh.com'})}), 'SOLD_OUT');
    expect(await reservedCountOf(ev.id)).toBe(1);
  });

  it('email sama dua kali → CONFLICT, dan kursi tidak bocor', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {quota: 10});

    await registerForEvent({eventId: ev.id, ...who()});
    await expectAppError(registerForEvent({eventId: ev.id, ...who()}), 'CONFLICT');
    expect(await reservedCountOf(ev.id)).toBe(1); // rollback membatalkan +1 dari percobaan kedua
  });

  it('email sama beda huruf besar/kecil → CONFLICT', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id);

    await registerForEvent({eventId: ev.id, ...who({email: 'budi@contoh.com'})});
    await expectAppError(registerForEvent({eventId: ev.id, ...who({email: 'BUDI@Contoh.com'})}), 'CONFLICT');
  });

  it('email tidak valid → VALIDATION', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id);
    await expectAppError(registerForEvent({eventId: ev.id, ...who({email: 'bukan-email'})}), 'VALIDATION');
  });
});
