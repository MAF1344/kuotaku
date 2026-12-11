'use server';

import {redirect} from 'next/navigation';
import {z} from 'zod';
import {createSupabaseServerClient} from '@/lib/supabase/server';

export type FormState = {error?: string};

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Email tidak valid')),
  password: z.string().min(8, 'Password minimal 8 karakter'),
});

export async function signUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = credentialsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return {error: parsed.error.issues[0]?.message};

  const supabase = await createSupabaseServerClient();
  const {error} = await supabase.auth.signUp(parsed.data);
  if (error) return {error: error.message};

  redirect('/onboarding');
}

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = credentialsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return {error: parsed.error.issues[0]?.message};

  const supabase = await createSupabaseServerClient();
  const {error} = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return {error: 'Email atau password salah'};

  redirect('/dashboard');
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect('/login');
}
