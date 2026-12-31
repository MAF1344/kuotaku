import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {eq} from 'drizzle-orm';
import {db, queryClient} from '@/db/client';
import {waitlistEntries} from '@/db/schema';
import {updateEvent} from '@/server/services/events';
import {registerForEvent} from '@/server/services/registrations';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {addMembership, createEvent, createOrg, createUser, createWaitlistEntry, ctxFor} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

describe('kuota dinaikkan saat ada antrean', () => {
  it('kursi baru diberikan ke antrean terdepan, bukan ke pendaftar baru', async () => {
    const org = await createOrg();
    const owner = await createUser();
    await addMembership(org.id, owner, 'owner');
    const ev = await createEvent(org.id, {price: 50_000, quota: 1, reservedCount: 1});
    const entry = await createWaitlistEntry(ev);

    await updateEvent(ctxFor(owner), ev.id, {title: ev.title, slug: ev.slug, startsAt: ev.startsAt, price: ev.price, quota: 2});

    const [after] = await db.select().from(waitlistEntries).where(eq(waitlistEntries.id, entry.id));
    expect(after.status).toBe('promoted');
    await expectAppError(registerForEvent({eventId: ev.id, name: 'Orang Baru', email: 'baru@test.dev'}), 'SOLD_OUT');
  });
});