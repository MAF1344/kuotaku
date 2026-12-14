import {eq} from 'drizzle-orm';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {db, queryClient} from '@/db/client';
import {events} from '@/db/schema';
import type {Role} from '@/server/authz';
import {closeEvent, createEvent, listEvents, publishEvent, updateEvent} from '@/server/services/events';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {addMembership, createEvent as seedEvent, createOrg, createUser, ctxFor} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function member(orgId: string, role: Role) {
  const user = await createUser();
  await addMembership(orgId, user, role);
  return ctxFor(user);
}

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000);

/** Input seperti dari FormData: semuanya string. */
const validInput = (over: Record<string, string> = {}) => ({
  title: 'Workshop Tes',
  slug: 'workshop-tes',
  startsAt: hoursFromNow(24 * 7).toISOString(),
  price: '50000',
  quota: '40',
  holdMinutes: '15',
  ...over,
});

/** Input yang identik dengan event yang sudah ada, kecuali field di `over`. */
const inputFor = (ev: typeof events.$inferSelect, over: Record<string, string> = {}) =>
  validInput({
    title: ev.title,
    slug: ev.slug,
    price: String(ev.price),
    quota: String(ev.quota),
    holdMinutes: String(ev.holdMinutes),
    startsAt: ev.startsAt.toISOString(),
    ...over,
  });

describe('createEvent()', () => {
  it('admin membuat event draft dari input string', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');

    const ev = await createEvent(admin, org.id, validInput());

    expect(ev).toMatchObject({
      orgId: org.id,
      status: 'draft',
      price: 50000,
      quota: 40,
      reservedCount: 0,
      holdMinutes: 15,
    });
  });

  it('staff tidak boleh membuat event → FORBIDDEN', async () => {
    const org = await createOrg();
    const staff = await member(org.id, 'staff');
    await expectAppError(createEvent(staff, org.id, validInput()), 'FORBIDDEN');
  });

  it('bukan anggota org → NOT_FOUND', async () => {
    const org = await createOrg();
    const otherOrg = await createOrg();
    const outsider = await member(otherOrg.id, 'owner');
    await expectAppError(createEvent(outsider, org.id, validInput()), 'NOT_FOUND');
  });

  it('slug sama di org yang sama → CONFLICT, tapi boleh di org lain', async () => {
    const orgA = await createOrg();
    const orgB = await createOrg();
    const adminA = await member(orgA.id, 'admin');
    const adminB = await member(orgB.id, 'admin');

    await createEvent(adminA, orgA.id, validInput());
    await expectAppError(createEvent(adminA, orgA.id, validInput()), 'CONFLICT');
    await expect(createEvent(adminB, orgB.id, validInput())).resolves.toBeTruthy();
  });

  it('kuota 0 → VALIDATION', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    await expectAppError(createEvent(admin, org.id, validInput({quota: '0'})), 'VALIDATION');
  });

  it('waktu mulai di masa lalu → VALIDATION', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const past = hoursFromNow(-1).toISOString();
    await expectAppError(createEvent(admin, org.id, validInput({startsAt: past})), 'VALIDATION');
  });
});

describe('updateEvent()', () => {
  it('IDOR: admin org A mengubah event org B lewat ID → NOT_FOUND, data tidak berubah', async () => {
    const orgA = await createOrg();
    const orgB = await createOrg();
    const adminA = await member(orgA.id, 'admin');
    const evB = await seedEvent(orgB.id);

    await expectAppError(updateEvent(adminA, evB.id, inputFor(evB, {title: 'Diretas'})), 'NOT_FOUND');

    const [after] = await db.select().from(events).where(eq(events.id, evB.id));
    expect(after.title).toBe(evB.title);
  });

  it('staff tidak boleh mengubah event → FORBIDDEN', async () => {
    const org = await createOrg();
    const staff = await member(org.id, 'staff');
    const ev = await seedEvent(org.id);
    await expectAppError(updateEvent(staff, ev.id, inputFor(ev)), 'FORBIDDEN');
  });

  it('eventId bukan UUID → NOT_FOUND', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    await expectAppError(updateEvent(admin, 'bukan-uuid', validInput()), 'NOT_FOUND');
  });

  it('admin boleh mengubah judul', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id);

    const updated = await updateEvent(admin, ev.id, inputFor(ev, {title: 'Judul Baru'}));
    expect(updated.title).toBe('Judul Baru');
  });

  it('kuota tidak boleh di bawah jumlah reservasi → CONFLICT', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id, {quota: 10, reservedCount: 5});
    await expectAppError(updateEvent(admin, ev.id, inputFor(ev, {quota: '3'})), 'CONFLICT');
  });

  it('harga tidak bisa diubah setelah ada pendaftar → CONFLICT', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id, {reservedCount: 1});
    await expectAppError(updateEvent(admin, ev.id, inputFor(ev, {price: '99000'})), 'CONFLICT');
  });

  it('slug tidak bisa diubah setelah dipublikasikan → CONFLICT', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id, {status: 'published'});
    await expectAppError(updateEvent(admin, ev.id, inputFor(ev, {slug: 'slug-baru'})), 'CONFLICT');
  });

  it('slug boleh diubah selama draft', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id, {status: 'draft'});

    const updated = await updateEvent(admin, ev.id, inputFor(ev, {slug: 'slug-baru'}));
    expect(updated.slug).toBe('slug-baru');
  });
});

describe('publishEvent() & closeEvent()', () => {
  it('draft → published; publish lagi → CONFLICT', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id, {status: 'draft'});

    const published = await publishEvent(admin, ev.id);
    expect(published.status).toBe('published');
    await expectAppError(publishEvent(admin, ev.id), 'CONFLICT');
  });

  it('close hanya dari published', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id, {status: 'draft'});

    await expectAppError(closeEvent(admin, ev.id), 'CONFLICT');
    await publishEvent(admin, ev.id);
    const closed = await closeEvent(admin, ev.id);
    expect(closed.status).toBe('closed');
  });

  it('staff tidak boleh publish → FORBIDDEN', async () => {
    const org = await createOrg();
    const staff = await member(org.id, 'staff');
    const ev = await seedEvent(org.id, {status: 'draft'});
    await expectAppError(publishEvent(staff, ev.id), 'FORBIDDEN');
  });

  it('event yang waktunya sudah lewat tidak bisa dipublikasikan → CONFLICT', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await seedEvent(org.id, {status: 'draft', startsAt: hoursFromNow(-1)});
    await expectAppError(publishEvent(admin, ev.id), 'CONFLICT');
  });
});

describe('listEvents()', () => {
  it('hanya event milik org itu, dan staff boleh melihat', async () => {
    const orgA = await createOrg();
    const orgB = await createOrg();
    const staffA = await member(orgA.id, 'staff');
    await seedEvent(orgA.id);
    await seedEvent(orgA.id);
    await seedEvent(orgB.id);

    const list = await listEvents(staffA, orgA.id);
    expect(list).toHaveLength(2);
    expect(list.every((e) => e.orgId === orgA.id)).toBe(true);
  });

  it('bukan anggota → NOT_FOUND', async () => {
    const org = await createOrg();
    const other = await createOrg();
    const outsider = await member(other.id, 'owner');
    await expectAppError(listEvents(outsider, org.id), 'NOT_FOUND');
  });
});
