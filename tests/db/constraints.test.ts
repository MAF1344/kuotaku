import {eq} from 'drizzle-orm';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {db, queryClient} from '@/db/client';
import {events} from '@/db/schema';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration, createWaitlistEntry} from '../helpers/factories';

/** Pastikan query ditolak oleh constraint dengan nama tertentu. */
async function expectConstraint(query: PromiseLike<unknown>, constraint: string) {
  const error = await Promise.resolve(query).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `seharusnya ditolak oleh ${constraint}`).not.toBeNull();
  // Drizzle membungkus error Postgres di .cause
  const pgError = ((error as {cause?: unknown}).cause ?? error) as {constraint_name?: string};
  expect(pgError.constraint_name).toBe(constraint);
}

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

describe('events: CHECK kuota', () => {
  it('menolak reserved_count melebihi quota', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {quota: 10});

    await expectConstraint(db.update(events).set({reservedCount: 11}).where(eq(events.id, ev.id)), 'events_reserved_within_quota');
  });

  it('menolak reserved_count negatif', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id);

    await expectConstraint(db.update(events).set({reservedCount: -1}).where(eq(events.id, ev.id)), 'events_reserved_within_quota');
  });

  it('mengizinkan reserved_count tepat sama dengan quota', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {quota: 10});

    const [updated] = await db.update(events).set({reservedCount: 10}).where(eq(events.id, ev.id)).returning();

    expect(updated.reservedCount).toBe(10);
  });
});

describe('registrations: 1 email aktif per event', () => {
  it('menolak email duplikat walau beda huruf besar/kecil', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id);
    await createRegistration(ev, {email: 'budi@contoh.com'});

    await expectConstraint(createRegistration(ev, {email: 'BUDI@Contoh.com'}), 'registrations_event_email_active_uq');
  });

  it('mengizinkan daftar ulang setelah reservasi lama expired', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id);
    await createRegistration(ev, {email: 'budi@contoh.com', status: 'expired'});

    const again = await createRegistration(ev, {email: 'budi@contoh.com'});
    expect(again.status).toBe('pending_payment');
  });
});

describe('waitlist_entries', () => {
  it('menolak email yang sudah menunggu di event yang sama', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id);
    await createWaitlistEntry(ev, {email: 'sari@contoh.com'});

    await expectConstraint(createWaitlistEntry(ev, {email: 'Sari@contoh.com'}), 'waitlist_event_email_waiting_uq');
  });

  it('memberi position yang terus naik (dasar urutan FIFO)', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id);
    const first = await createWaitlistEntry(ev);
    const second = await createWaitlistEntry(ev);

    expect(second.position).toBeGreaterThan(first.position);
  });
});
