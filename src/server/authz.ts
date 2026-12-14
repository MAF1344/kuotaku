import {and, eq} from 'drizzle-orm';
import {z} from 'zod';
import {db} from '@/db/client';
import {memberRole, memberships} from '@/db/schema';
import {AppError} from '@/lib/errors';
import type {Ctx} from './context';

export type Role = (typeof memberRole.enumValues)[number];

/** Matriks RBAC — sumber kebenaran tunggal (PRD §6). */
export const PERMISSIONS = {
  'org:manage_members': ['owner'],
  'org:update': ['owner'],
  'event:create': ['owner', 'admin'],
  'event:update': ['owner', 'admin'],
  'event:publish': ['owner', 'admin'],
  'registration:read': ['owner', 'admin', 'staff'],
  'registration:export': ['owner', 'admin'],
  'ticket:checkin': ['owner', 'admin', 'staff'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function requireUser(ctx: Ctx) {
  if (!ctx.user) throw new AppError('UNAUTHENTICATED');
  return ctx.user;
}

/**
 * Pastikan user adalah anggota org dan perannya punya permission.
 * - Belum login               → UNAUTHENTICATED
 * - Bukan anggota org / id ngawur → NOT_FOUND (tidak membocorkan keberadaan org)
 * - Anggota tapi peran kurang → FORBIDDEN
 */
export async function authorize(ctx: Ctx, orgId: string, permission: Permission) {
  const user = requireUser(ctx);
  if (!z.uuid().safeParse(orgId).success) throw new AppError('NOT_FOUND');

  const [membership] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, user.id)))
    .limit(1);

  if (!membership) throw new AppError('NOT_FOUND');
  if (!can(membership.role, permission)) throw new AppError('FORBIDDEN');
  return membership;
}
