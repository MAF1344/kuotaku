import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {queryClient} from '@/db/client';
import {getPublicEvent} from '@/server/services/events';
import {getRegistrationByCode, registerForEvent} from '@/server/services/registrations';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {createEvent, createOrg} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

describe('getPublicEvent()', () => {
  it('event published tampil beserta nama organisasi', async () => {
    const org = await createOrg({slug: 'komunitas-a', name: 'Komunitas A'});
    const ev = await createEvent(org.id, {slug: 'workshop', status: 'published'});

    const pub = await getPublicEvent('komunitas-a', 'workshop');
    expect(pub).toMatchObject({id: ev.id, orgName: 'Komunitas A'});
  });

  it('event draft → NOT_FOUND', async () => {
    const org = await createOrg({slug: 'komunitas-a'});
    await createEvent(org.id, {slug: 'workshop', status: 'draft'});
    await expectAppError(getPublicEvent('komunitas-a', 'workshop'), 'NOT_FOUND');
  });

  it('slug organisasi salah → NOT_FOUND', async () => {
    const org = await createOrg({slug: 'komunitas-a'});
    await createEvent(org.id, {slug: 'workshop', status: 'published'});
    await expectAppError(getPublicEvent('komunitas-b', 'workshop'), 'NOT_FOUND');
  });
});

describe('getRegistrationByCode()', () => {
  it('menemukan registrasi tanpa membocorkan email', async () => {
    const org = await createOrg();
    const ev = await createEvent(org.id, {price: 50_000});
    const reg = await registerForEvent({eventId: ev.id, name: 'Budi', email: 'budi@test.dev'});

    const found = await getRegistrationByCode(reg.code);
    expect(found).toMatchObject({code: reg.code, status: 'pending_payment', eventTitle: ev.title});
    expect(found).not.toHaveProperty('email');
  });

  it('format kode salah → NOT_FOUND', async () => {
    await expectAppError(getRegistrationByCode('ngawur'), 'NOT_FOUND');
  });

  it('format benar tapi tidak ada → NOT_FOUND', async () => {
    await expectAppError(getRegistrationByCode('R-AAAAAAAAAA'), 'NOT_FOUND');
  });
});
