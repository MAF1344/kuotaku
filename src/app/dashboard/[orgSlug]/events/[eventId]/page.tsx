import {io} from 'next/cache';
import {notFound, redirect} from 'next/navigation';
import {Suspense} from 'react';
import {toWibInput} from '@/lib/datetime';
import {isAppError} from '@/lib/errors';
import {can} from '@/server/authz';
import {requireOrg} from '@/server/org-page';
import {getEvent} from '@/server/services/events';
import {updateEventAction} from '../actions';
import {EventForm} from '../event-form';

type Params = PageProps<'/dashboard/[orgSlug]/events/[eventId]'>['params'];

export default function EditEventPage({params}: PageProps<'/dashboard/[orgSlug]/events/[eventId]'>) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Memuat…</p>}>
      <EditEventContent params={params} />
    </Suspense>
  );
}

async function EditEventContent({params}: {params: Params}) {
  await io();
  const {orgSlug, eventId} = await params;
  const {ctx, org} = await requireOrg(orgSlug);
  if (!can(org.role, 'event:update')) redirect(`/dashboard/${orgSlug}/events`);

  let event;
  try {
    event = await getEvent(ctx, eventId);
  } catch (err) {
    if (isAppError(err, 'NOT_FOUND')) notFound();
    throw err;
  }
  if (event.orgId !== org.id) notFound(); // URL org tidak cocok dengan pemilik event

  return (
    <section className="max-w-xl space-y-4">
      <h2 className="text-lg font-semibold">Edit event</h2>
      <EventForm
        action={updateEventAction.bind(null, orgSlug, event.id)}
        defaults={{
          title: event.title,
          slug: event.slug,
          description: event.description ?? '',
          venue: event.venue ?? '',
          startsAt: toWibInput(event.startsAt),
          price: String(event.price),
          quota: String(event.quota),
          holdMinutes: String(event.holdMinutes),
        }}
        submitLabel="Simpan perubahan"
        slugLocked={event.status !== 'draft'}
        priceLocked={event.reservedCount > 0}
      />
    </section>
  );
}
