import {and, eq, sql} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '@/db/client';
import {memberships, organizations} from '@/db/schema';
import {AppError} from '@/lib/errors';
import {parseInput} from '@/lib/validation';
import {authorize, requireUser} from '../authz';
import type {Ctx} from '../context';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug hanya boleh huruf kecil, angka, dan tanda hubung');

const createOrgSchema = z.object({
  name: z.string().trim().min(3).max(80),
  slug: slugSchema,
});

const addMemberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum(['admin', 'staff']),
});

const roleSchema = z.enum(['owner', 'admin', 'staff']);

// ---------- Organisasi ----------

/** Buat organisasi baru; pembuatnya otomatis jadi owner (satu transaksi). */
export async function createOrganization(ctx: Ctx, input: unknown) {
  const user = requireUser(ctx);
  const data = parseInput(createOrgSchema, input);

  return db.transaction(async (tx) => {
    const [org] = await tx.insert(organizations).values(data).onConflictDoNothing({target: organizations.slug}).returning();

    if (!org) throw new AppError('CONFLICT', 'Slug organisasi sudah dipakai');

    await tx.insert(memberships).values({
      orgId: org.id,
      userId: user.id,
      email: user.email,
      role: 'owner',
    });

    return org;
  });
}

export async function listMyOrganizations(ctx: Ctx) {
  const user = requireUser(ctx);

  return db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(eq(memberships.userId, user.id))
    .orderBy(organizations.createdAt);
}

// ---------- Anggota ----------

/** Daftar anggota satu organisasi. Hanya owner. */
export async function listMembers(ctx: Ctx, orgId: string) {
  await authorize(ctx, orgId, 'org:manage_members');
  return db.select({userId: memberships.userId, email: memberships.email, role: memberships.role}).from(memberships).where(eq(memberships.orgId, orgId)).orderBy(memberships.createdAt);
}

/** Tambah anggota berdasarkan email user yang sudah terdaftar di Supabase Auth. */
export async function addMember(ctx: Ctx, orgId: string, input: unknown) {
  await authorize(ctx, orgId, 'org:manage_members');
  const {email, role} = parseInput(addMemberSchema, input);

  const [target] = await db.execute<{id: string; email: string}>(sql`SELECT id, email FROM auth.users WHERE lower(email) = ${email} LIMIT 1`);
  if (!target) throw new AppError('NOT_FOUND', 'Email belum terdaftar di KuotaKu');

  const [created] = await db.insert(memberships).values({orgId, userId: target.id, email: target.email, role}).onConflictDoNothing().returning();

  if (!created) throw new AppError('CONFLICT', 'User sudah menjadi anggota organisasi ini');
  return created;
}

/** Kunci baris owner, lalu tolak jika target adalah satu-satunya owner. */
async function assertNotLastOwner(tx: Tx, orgId: string, userId: string) {
  const owners = await tx
    .select({userId: memberships.userId})
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'owner')))
    .for('update');

  if (owners.length === 1 && owners[0].userId === userId) {
    throw new AppError('CONFLICT', 'Organisasi harus punya minimal satu owner');
  }
}

export async function changeMemberRole(ctx: Ctx, orgId: string, userId: string, input: unknown) {
  await authorize(ctx, orgId, 'org:manage_members');
  const targetId = parseInput(z.uuid(), userId);
  const role = parseInput(roleSchema, input);

  return db.transaction(async (tx) => {
    if (role !== 'owner') await assertNotLastOwner(tx, orgId, targetId);

    const [updated] = await tx
      .update(memberships)
      .set({role})
      .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, targetId)))
      .returning();

    if (!updated) throw new AppError('NOT_FOUND');
    return updated;
  });
}

export async function removeMember(ctx: Ctx, orgId: string, userId: string) {
  await authorize(ctx, orgId, 'org:manage_members');
  const targetId = parseInput(z.uuid(), userId);

  await db.transaction(async (tx) => {
    await assertNotLastOwner(tx, orgId, targetId);

    const [deleted] = await tx
      .delete(memberships)
      .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, targetId)))
      .returning();

    if (!deleted) throw new AppError('NOT_FOUND');
  });
}

/** Ambil org berdasarkan slug, HANYA jika user adalah anggotanya. */
export async function getMyOrgBySlug(ctx: Ctx, slug: string) {
  const user = requireUser(ctx);

  const [row] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      role: memberships.role,
    })
    .from(organizations)
    .innerJoin(memberships, and(eq(memberships.orgId, organizations.id), eq(memberships.userId, user.id)))
    .where(eq(organizations.slug, slug))
    .limit(1);

  if (!row) throw new AppError('NOT_FOUND');
  return row;
}
