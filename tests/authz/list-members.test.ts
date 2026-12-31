import {afterAll, beforeEach, describe, expect, it} from 'vitest';
import {queryClient} from '@/db/client';
import {listMembers} from '@/server/services/orgs';
import {expectAppError} from '../helpers/assert';
import {resetDb} from '../helpers/db';
import {addMembership, createOrg, createUser, ctxFor} from '../helpers/factories';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await queryClient.end();
});

describe('listMembers()', () => {
  it('owner hanya melihat anggota organisasinya sendiri', async () => {
    const [orgA, orgB] = [await createOrg(), await createOrg()];
    const [owner, staff, outsider] = [await createUser(), await createUser(), await createUser()];
    await addMembership(orgA.id, owner, 'owner');
    await addMembership(orgA.id, staff, 'staff');
    await addMembership(orgB.id, outsider, 'owner');

    const rows = await listMembers(ctxFor(owner), orgA.id);
    expect(rows.map((r) => r.email).sort()).toEqual([owner.email, staff.email].sort());
  });

  it('staff → FORBIDDEN, orang luar → NOT_FOUND', async () => {
    const org = await createOrg();
    const [staff, outsider] = [await createUser(), await createUser()];
    await addMembership(org.id, staff, 'staff');

    await expectAppError(listMembers(ctxFor(staff), org.id), 'FORBIDDEN');
    await expectAppError(listMembers(ctxFor(outsider), org.id), 'NOT_FOUND');
  });
});
