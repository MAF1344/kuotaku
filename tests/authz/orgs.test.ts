import {and, eq} from 'drizzle-orm';
import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {db, queryClient} from '@/db/client';
import {memberships} from '@/db/schema';
import {addMember, changeMemberRole, createOrganization, listMyOrganizations, removeMember} from '@/server/services/orgs';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {addMembership, createUser, ctxFor} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

describe('createOrganization()', () => {
  it('membuat org dan menjadikan pembuatnya owner', async () => {
    const user = await createUser();
    const org = await createOrganization(ctxFor(user), {name: 'Komunitas Tes', slug: 'Komunitas-Tes'});

    expect(org.slug).toBe('komunitas-tes'); // dinormalisasi ke huruf kecil
    const mine = await listMyOrganizations(ctxFor(user));
    expect(mine).toEqual([expect.objectContaining({id: org.id, role: 'owner'})]);
  });

  it('slug yang sudah dipakai → CONFLICT', async () => {
    const [a, b] = await Promise.all([createUser(), createUser()]);
    await createOrganization(ctxFor(a), {name: 'Org A', slug: 'sama'});
    await expectAppError(createOrganization(ctxFor(b), {name: 'Org B', slug: 'sama'}), 'CONFLICT');
  });

  it('slug tidak valid → VALIDATION', async () => {
    const user = await createUser();
    await expectAppError(createOrganization(ctxFor(user), {name: 'Org', slug: 'spasi tidak boleh'}), 'VALIDATION');
  });
});

describe('manajemen anggota', () => {
  async function setup() {
    const owner = await createUser();
    const org = await createOrganization(ctxFor(owner), {name: 'Org Tes', slug: 'org-tes'});
    return {owner, org};
  }

  it('owner menambah user terdaftar sebagai staff', async () => {
    const {owner, org} = await setup();
    const target = await createUser();

    const m = await addMember(ctxFor(owner), org.id, {email: target.email.toUpperCase(), role: 'staff'});
    expect(m).toMatchObject({userId: target.id, role: 'staff'});
  });

  it('email yang belum terdaftar → NOT_FOUND', async () => {
    const {owner, org} = await setup();
    await expectAppError(addMember(ctxFor(owner), org.id, {email: 'belum-ada@test.dev', role: 'staff'}), 'NOT_FOUND');
  });

  it('menambah anggota yang sudah ada → CONFLICT', async () => {
    const {owner, org} = await setup();
    const target = await createUser();
    await addMember(ctxFor(owner), org.id, {email: target.email, role: 'staff'});

    await expectAppError(addMember(ctxFor(owner), org.id, {email: target.email, role: 'admin'}), 'CONFLICT');
  });

  it('admin tidak boleh menambah anggota → FORBIDDEN', async () => {
    const {org} = await setup();
    const admin = await createUser();
    await addMembership(org.id, admin, 'admin');
    const target = await createUser();

    await expectAppError(addMember(ctxFor(admin), org.id, {email: target.email, role: 'staff'}), 'FORBIDDEN');
  });

  it('owner terakhir tidak bisa dihapus → CONFLICT', async () => {
    const {owner, org} = await setup();
    await expectAppError(removeMember(ctxFor(owner), org.id, owner.id), 'CONFLICT');
  });

  it('owner terakhir tidak bisa diturunkan perannya → CONFLICT', async () => {
    const {owner, org} = await setup();
    await expectAppError(changeMemberRole(ctxFor(owner), org.id, owner.id, 'admin'), 'CONFLICT');
  });

  it('owner boleh keluar jika masih ada owner lain', async () => {
    const {owner, org} = await setup();
    const coOwner = await createUser();
    await addMembership(org.id, coOwner, 'owner');

    await removeMember(ctxFor(owner), org.id, owner.id);

    const rows = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.orgId, org.id), eq(memberships.role, 'owner')));
    expect(rows.map((r) => r.userId)).toEqual([coOwner.id]);
  });
});
