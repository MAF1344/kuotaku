import {notFound, redirect} from 'next/navigation';
import {cache} from 'react';
import {isAppError} from '@/lib/errors';
import {getMyOrgBySlug} from './services/orgs';
import {getContext} from './session';

/** Pastikan user login dan anggota org ber-slug itu. Kalau tidak: redirect ke login / 404. */
export const requireOrg = cache(async (orgSlug: string) => {
  const ctx = await getContext();
  const user = ctx.user;
  if (!user) redirect('/login');

  try {
    const org = await getMyOrgBySlug(ctx, orgSlug);
    return {ctx, user, org};
  } catch (err) {
    if (isAppError(err, 'NOT_FOUND')) notFound();
    throw err;
  }
});
