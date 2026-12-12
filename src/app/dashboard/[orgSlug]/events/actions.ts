'use server';

import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {wibInputToIso} from '@/lib/datetime';
import {isAppError} from '@/lib/errors';
import {requireOrg} from '@/server/org-page';
import {closeEvent, createEvent, publishEvent, updateEvent} from '@/server/services/events';
import {getContext} from '@/server/session';

export type EventFormState = {error?: string; values?: Record<string, string>};
export type ActionState = {error?: string};

function readInput(formData: FormData) {
  return {
    title: formData.get('title'),
    slug: formData.get('slug'),
    description: formData.get('description'),
    venue: formData.get('venue'),
    startsAt: wibInputToIso(formData.get('startsAt')),
    price: formData.get('price'),
    quota: formData.get('quota'),
    holdMinutes: formData.get('holdMinutes'),
  };
}

/** Ubah AppError jadi state form; error tak dikenal dilempar ulang. */
function failure(err: unknown, formData?: FormData): EventFormState {
  if (isAppError(err, 'UNAUTHENTICATED')) redirect('/login');
  if (!isAppError(err)) throw err;

  // Kembalikan isian user: React 19 mereset form setelah action selesai.
  const values: Record<string, string> = {};
  if (formData) {
    for (const [key, value] of formData.entries()) {
      if (typeof value === 'string') values[key] = value;
    }
  }
  return {
    error: err.code === 'NOT_FOUND' ? 'Data tidak ditemukan' : err.message,
    values: formData ? values : undefined,
  };
}

export async function createEventAction(orgSlug: string, _prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const {ctx, org} = await requireOrg(orgSlug);
  try {
    await createEvent(ctx, org.id, readInput(formData));
  } catch (err) {
    return failure(err, formData);
  }
  redirect(`/dashboard/${orgSlug}/events`);
}

export async function updateEventAction(orgSlug: string, eventId: string, _prev: EventFormState, formData: FormData): Promise<EventFormState> {
  const ctx = await getContext();
  try {
    await updateEvent(ctx, eventId, readInput(formData));
  } catch (err) {
    return failure(err, formData);
  }
  redirect(`/dashboard/${orgSlug}/events`);
}

export async function publishEventAction(orgSlug: string, eventId: string): Promise<ActionState> {
  const ctx = await getContext();
  try {
    await publishEvent(ctx, eventId);
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/dashboard/${orgSlug}/events`);
  return {};
}

export async function closeEventAction(orgSlug: string, eventId: string): Promise<ActionState> {
  const ctx = await getContext();
  try {
    await closeEvent(ctx, eventId);
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/dashboard/${orgSlug}/events`);
  return {};
}
