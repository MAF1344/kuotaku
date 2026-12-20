import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {events, registrations} from '@/db/schema';
import {releaseRegistration, type ReleaseStatus} from '@/server/services/release';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function setup() {
  const org = await createOrg();
  const event = await createEvent(org.id, {quota: 5, reservedCount: 1, price: 50000});
  const reg = await createRegistration(event); // pending_payment
  return {event, reg};
}

const release = (id: string, status: ReleaseStatus) => db.transaction((tx) => releaseRegistration(tx, id, status));
const regOf = async (id: string) => (await db.select().from(registrations).where(eq(registrations.id, id)))[0];
const countOf = async (id: string) => (await db.select({c: events.reservedCount}).from(events).where(eq(events.id, id)))[0].c;

describe('release_registration()', () => {
  it('pending → cancelled: kursi kembali, released_at terisi', async () => {
    const {event, reg} = await setup();
    expect(await release(reg.id, 'cancelled')).toBe(true);
    const after = await regOf(reg.id);
    expect(after.status).toBe('cancelled');
    expect(after.releasedAt).not.toBeNull();
    expect(await countOf(event.id)).toBe(0);
  });

  it('pending → expired', async () => {
    const {event, reg} = await setup();
    expect(await release(reg.id, 'expired')).toBe(true);
    expect((await regOf(reg.id)).status).toBe('expired');
    expect(await countOf(event.id)).toBe(0);
  });

  it('dipanggil dua kali: kursi hanya dikembalikan sekali', async () => {
    const {event, reg} = await setup();
    expect(await release(reg.id, 'expired')).toBe(true);
    expect(await release(reg.id, 'expired')).toBe(false);
    expect(await countOf(event.id)).toBe(0);
  });

  it('registrasi yang sudah confirmed tidak dilepas', async () => {
    const org = await createOrg();
    const event = await createEvent(org.id, {quota: 5, reservedCount: 1, price: 50000});
    const reg = await createRegistration(event, {status: 'confirmed', reservedUntil: null});
    expect(await release(reg.id, 'expired')).toBe(false);
    expect((await regOf(reg.id)).status).toBe('confirmed');
    expect(await countOf(event.id)).toBe(1);
  });

  it('10 pemanggil paralel: tepat satu yang melepas, kursi dikembalikan sekali', async () => {
    const {event, reg} = await setup();
    const results = await Promise.all(Array.from({length: 10}, () => release(reg.id, 'expired')));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await countOf(event.id)).toBe(0);
  });

  it('registrasi tak dikenal → false', async () => {
    expect(await release(crypto.randomUUID(), 'expired')).toBe(false);
  });

  it('status tujuan selain expired/cancelled ditolak', async () => {
    const {reg} = await setup();
    await expect(release(reg.id, 'confirmed' as unknown as ReleaseStatus)).rejects.toThrow();
  });
});
