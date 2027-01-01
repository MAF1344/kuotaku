'use server';

import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {isAppError} from '@/lib/errors';
import {requireOrg} from '@/server/org-page';
import {addMember, changeMemberRole, removeMember} from '@/server/services/orgs';

export type MemberFormState = {error?: string};

function failure(err: unknown): MemberFormState {
  if (isAppError(err, 'UNAUTHENTICATED')) redirect('/login');
  if (isAppError(err)) return {error: err.message};
  throw err;
}

export async function addMemberAction(orgSlug: string, _prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const {ctx, org} = await requireOrg(orgSlug);
  try {
    await addMember(ctx, org.id, {email: formData.get('email'), role: formData.get('role')});
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/dashboard/${orgSlug}/members`);
  return {};
}

export async function changeRoleAction(orgSlug: string, userId: string, _prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const {ctx, org, user} = await requireOrg(orgSlug);
  const role = formData.get('role');
  try {
    await changeMemberRole(ctx, org.id, userId, role);
  } catch (err) {
    return failure(err);
  }
  // Owner yang menurunkan perannya sendiri tidak boleh lagi membuka halaman ini.
  if (userId === user.id && role !== 'owner') redirect(`/dashboard/${orgSlug}/events`);
  revalidatePath(`/dashboard/${orgSlug}/members`);
  return {};
}

export async function removeMemberAction(orgSlug: string, userId: string): Promise<MemberFormState> {
  const {ctx, org, user} = await requireOrg(orgSlug);
  try {
    await removeMember(ctx, org.id, userId);
  } catch (err) {
    return failure(err);
  }
  if (userId === user.id) redirect('/dashboard');
  revalidatePath(`/dashboard/${orgSlug}/members`);
  return {};
}
