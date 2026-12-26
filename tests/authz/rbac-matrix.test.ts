import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {db, queryClient} from '@/db/client';
import {authorize, type Permission} from '@/server/authz';
import {closeEvent, getEvent, publishEvent, updateEvent} from '@/server/services/events';
import {exportRegistrationsCsv, listRegistrations} from '@/server/services/registrations';
import {checkinTicket, issueTicket} from '@/server/services/tickets';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {addMembership, createEvent, createOrg, createRegistration, createUser, ctxFor} from '../helpers/factories';

type ActorKey = 'owner' | 'admin' | 'staff' | 'other_org_owner' | 'non_member';
type Expected = 'allow' | 'FORBIDDEN' | 'NOT_FOUND';

const MATRIX: Array<[Permission, ActorKey, Expected]> = [
  ['org:manage_members', 'owner', 'allow'],
  ['org:manage_members', 'admin', 'FORBIDDEN'],
  ['org:manage_members', 'staff', 'FORBIDDEN'],
  ['org:manage_members', 'other_org_owner', 'NOT_FOUND'],
  ['org:manage_members', 'non_member', 'NOT_FOUND'],

  ['org:update', 'owner', 'allow'],
  ['org:update', 'admin', 'FORBIDDEN'],
  ['org:update', 'staff', 'FORBIDDEN'],
  ['org:update', 'other_org_owner', 'NOT_FOUND'],
  ['org:update', 'non_member', 'NOT_FOUND'],

  ['event:create', 'owner', 'allow'],
  ['event:create', 'admin', 'allow'],
  ['event:create', 'staff', 'FORBIDDEN'],
  ['event:create', 'other_org_owner', 'NOT_FOUND'],
  ['event:create', 'non_member', 'NOT_FOUND'],

  ['event:update', 'owner', 'allow'],
  ['event:update', 'admin', 'allow'],
  ['event:update', 'staff', 'FORBIDDEN'],
  ['event:update', 'other_org_owner', 'NOT_FOUND'],
  ['event:update', 'non_member', 'NOT_FOUND'],

  ['event:publish', 'owner', 'allow'],
  ['event:publish', 'admin', 'allow'],
  ['event:publish', 'staff', 'FORBIDDEN'],
  ['event:publish', 'other_org_owner', 'NOT_FOUND'],
  ['event:publish', 'non_member', 'NOT_FOUND'],

  ['registration:read', 'owner', 'allow'],
  ['registration:read', 'admin', 'allow'],
  ['registration:read', 'staff', 'allow'],
  ['registration:read', 'other_org_owner', 'NOT_FOUND'],
  ['registration:read', 'non_member', 'NOT_FOUND'],

  ['registration:export', 'owner', 'allow'],
  ['registration:export', 'admin', 'allow'],
  ['registration:export', 'staff', 'FORBIDDEN'],
  ['registration:export', 'other_org_owner', 'NOT_FOUND'],
  ['registration:export', 'non_member', 'NOT_FOUND'],

  ['ticket:checkin', 'owner', 'allow'],
  ['ticket:checkin', 'admin', 'allow'],
  ['ticket:checkin', 'staff', 'allow'],
  ['ticket:checkin', 'other_org_owner', 'NOT_FOUND'],
  ['ticket:checkin', 'non_member', 'NOT_FOUND'],
];

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

async function setupTenants() {
  const orgA = await createOrg({name: 'Org A'});
  const orgB = await createOrg({name: 'Org B'});

  const [ownerA, adminA, staffA, ownerB, adminB, nonMember] = await Promise.all([
    createUser(),
    createUser(),
    createUser(),
    createUser(),
    createUser(),
    createUser(),
  ]);

  await addMembership(orgA.id, ownerA, 'owner');
  await addMembership(orgA.id, adminA, 'admin');
  await addMembership(orgA.id, staffA, 'staff');
  await addMembership(orgB.id, ownerB, 'owner');
  await addMembership(orgB.id, adminB, 'admin');

  const actors: Record<ActorKey, typeof ownerA> = {
    owner: ownerA,
    admin: adminA,
    staff: staffA,
    other_org_owner: ownerB,
    non_member: nonMember,
  };

  return {orgA, orgB, ownerA, adminA, staffA, ownerB, adminB, nonMember, actors};
}

describe('RBAC matrix (8 permission × 5 aktor = 40 tes)', () => {
  it.each(MATRIX)('%s oleh %s → %s', async (permission, actorKey, expected) => {
    const {orgA, actors} = await setupTenants();
    const actor = actors[actorKey];

    if (expected === 'allow') {
      const membership = await authorize(ctxFor(actor), orgA.id, permission);
      expect(membership.orgId).toBe(orgA.id);
    } else {
      await expectAppError(authorize(ctxFor(actor), orgA.id, permission), expected);
    }
  });
});

describe('isolasi lintas tenant (IDOR)', () => {
  it('admin org A tidak bisa membaca, mengubah, mempublikasikan, atau menutup event org B', async () => {
    const {orgB, adminA} = await setupTenants();
    const eventB = await createEvent(orgB.id, {status: 'draft'});
    const ctx = ctxFor(adminA);

    await expectAppError(getEvent(ctx, eventB.id), 'NOT_FOUND');
    await expectAppError(
      updateEvent(ctx, eventB.id, {
        title: 'Diretas',
        slug: eventB.slug,
        startsAt: eventB.startsAt.toISOString(),
        price: 0,
        quota: 10,
        holdMinutes: 15,
      }),
      'NOT_FOUND',
    );
    await expectAppError(publishEvent(ctx, eventB.id), 'NOT_FOUND');
    await expectAppError(closeEvent(ctx, eventB.id), 'NOT_FOUND');
  });

  it('admin org A tidak bisa melihat atau mengekspor pendaftar event org B', async () => {
    const {orgB, adminA} = await setupTenants();
    const eventB = await createEvent(orgB.id);
    await createRegistration(eventB, {status: 'confirmed', reservedUntil: null});
    const ctx = ctxFor(adminA);

    await expectAppError(listRegistrations(ctx, eventB.id), 'NOT_FOUND');
    await expectAppError(exportRegistrationsCsv(ctx, eventB.id), 'NOT_FOUND');
  });

  it('owner org A tidak bisa check-in tiket milik event org B', async () => {
    const {orgB, ownerA} = await setupTenants();
    const eventB = await createEvent(orgB.id);
    const regB = await createRegistration(eventB, {status: 'confirmed', reservedUntil: null});
    const issued = await db.transaction((tx) => issueTicket(tx, regB));
    if (!issued.ticketCode) throw new Error('Tiket setup gagal dibuat');

    await expectAppError(checkinTicket(ctxFor(ownerA), issued.ticketCode), 'NOT_FOUND');
  });
});
