import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {queryClient} from '@/db/client';
import type {Role} from '@/server/authz';
import {exportRegistrationsCsv, listRegistrations} from '@/server/services/registrations';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {addMembership, createEvent, createOrg, createRegistration, createUser, ctxFor} from '../helpers/factories';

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

describe('listRegistrations()', () => {
  it('staff boleh melihat, hanya pendaftar event itu', async () => {
    const org = await createOrg();
    const staff = await member(org.id, 'staff');
    const ev = await createEvent(org.id);
    const other = await createEvent(org.id);
    await createRegistration(ev);
    await createRegistration(ev);
    await createRegistration(other);

    const rows = await listRegistrations(staff, ev.id);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.eventId === ev.id)).toBe(true);
  });

  it('filter status', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await createEvent(org.id);
    await createRegistration(ev, {status: 'confirmed'});
    await createRegistration(ev, {status: 'pending_payment'});

    const rows = await listRegistrations(admin, ev.id, {status: 'confirmed'});
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('confirmed');
  });

  it('status filter tidak dikenal → VALIDATION', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await createEvent(org.id);
    await expectAppError(listRegistrations(admin, ev.id, {status: 'hacked'}), 'VALIDATION');
  });

  it('IDOR: admin org lain → NOT_FOUND', async () => {
    const orgA = await createOrg();
    const orgB = await createOrg();
    const adminA = await member(orgA.id, 'admin');
    const evB = await createEvent(orgB.id);
    await createRegistration(evB);

    await expectAppError(listRegistrations(adminA, evB.id), 'NOT_FOUND');
  });
});

describe('exportRegistrationsCsv()', () => {
  it('admin mendapat CSV berisi header dan baris, dengan rumus dinetralkan', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    const ev = await createEvent(org.id, {slug: 'workshop-csv'});
    await createRegistration(ev, {name: '=1+1 Tes', status: 'confirmed'});

    const {filename, csv} = await exportRegistrationsCsv(admin, ev.id);

    expect(filename).toBe('pendaftar-workshop-csv.csv');
    const lines = csv.trimEnd().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^Kode,Nama,Email/);
    expect(csv).toContain("'=1+1 Tes");
  });

  it('staff tidak boleh mengekspor → FORBIDDEN', async () => {
    const org = await createOrg();
    const staff = await member(org.id, 'staff');
    const ev = await createEvent(org.id);
    await expectAppError(exportRegistrationsCsv(staff, ev.id), 'FORBIDDEN');
  });

  it('org lain → NOT_FOUND', async () => {
    const orgA = await createOrg();
    const orgB = await createOrg();
    const adminA = await member(orgA.id, 'admin');
    const evB = await createEvent(orgB.id);
    await expectAppError(exportRegistrationsCsv(adminA, evB.id), 'NOT_FOUND');
  });

  it('eventId bukan UUID → NOT_FOUND', async () => {
    const org = await createOrg();
    const admin = await member(org.id, 'admin');
    await expectAppError(exportRegistrationsCsv(admin, 'bukan-uuid'), 'NOT_FOUND');
  });
});
