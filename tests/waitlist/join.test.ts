import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {queryClient} from '@/db/client';
import {joinWaitlist} from '@/server/services/waitlist';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg, createRegistration} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function fullEvent() {
  const org = await createOrg();
  return createEvent(org.id, {quota: 1, reservedCount: 1, status: 'published'});
}

describe('joinWaitlist()', () => {
  it('event penuh → masuk antrean dengan urutan 1, 2, ...', async () => {
    const ev = await fullEvent();
    const a = await joinWaitlist({eventId: ev.id, name: 'Ani', email: 'ani@test.dev'});
    const b = await joinWaitlist({eventId: ev.id, name: 'Budi', email: 'budi@test.dev'});
    expect([a.rank, b.rank]).toEqual([1, 2]);
  });

  it('masih ada kursi → CONFLICT (daftar langsung saja)', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {quota: 5, reservedCount: 1});
    await expectAppError(joinWaitlist({eventId: ev.id, name: 'Ani', email: 'ani@test.dev'}), 'CONFLICT');
  });

  it('email sudah di antrean (beda huruf besar/kecil) → CONFLICT', async () => {
    const ev = await fullEvent();
    await joinWaitlist({eventId: ev.id, name: 'Ani', email: 'ani@test.dev'});
    await expectAppError(joinWaitlist({eventId: ev.id, name: 'Ani', email: 'ANI@test.dev'}), 'CONFLICT');
  });

  it('email yang sudah punya registrasi aktif → CONFLICT', async () => {
    const ev = await fullEvent();
    await createRegistration(ev, {email: 'ani@test.dev', status: 'confirmed'});
    await expectAppError(joinWaitlist({eventId: ev.id, name: 'Ani', email: 'ani@test.dev'}), 'CONFLICT');
  });

  it('event draft → NOT_FOUND', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {status: 'draft', quota: 1, reservedCount: 1});
    await expectAppError(joinWaitlist({eventId: ev.id, name: 'Ani', email: 'ani@test.dev'}), 'NOT_FOUND');
  });
});
