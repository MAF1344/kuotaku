import {cache} from 'react';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import type {Ctx} from './context';

/** Ambil user yang sedang login sebagai Ctx. Di-cache per request. */
export const getContext = cache(async (): Promise<Ctx> => {
  const supabase = await createSupabaseServerClient();
  const {data} = await supabase.auth.getClaims();
  const claims = data?.claims;

  if (!claims?.sub || !claims.email) return {user: null};
  return {user: {id: claims.sub, email: claims.email}};
});
