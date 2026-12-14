'use server';

import {redirect} from 'next/navigation';
import {isAppError} from '@/lib/errors';
import {createOrganization} from '@/server/services/orgs';
import {getContext} from '@/server/session';

export type OnboardingState = {error?: string};

export async function createOrgAction(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const ctx = await getContext();
  let slug: string;

  try {
    const org = await createOrganization(ctx, {
      name: formData.get('name'),
      slug: formData.get('slug'),
    });
    slug = org.slug;
  } catch (err) {
    if (isAppError(err, 'UNAUTHENTICATED')) redirect('/login');
    if (isAppError(err)) return {error: err.message};
    throw err;
  }

  // redirect() di luar try/catch: ia bekerja dengan melempar error khusus
  redirect(`/dashboard/${slug}`);
}
