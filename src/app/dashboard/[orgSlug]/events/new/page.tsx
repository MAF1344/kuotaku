import {io} from 'next/cache';
import {redirect} from 'next/navigation';
import {Suspense} from 'react';
import {can} from '@/server/authz';
import {requireOrg} from '@/server/org-page';
import {createEventAction} from '../actions';
import {EventForm, type EventDefaults} from '../event-form';

type Params = PageProps<'/dashboard/[orgSlug]/events/new'>['params'];

const EMPTY: EventDefaults = {
  title: '',
  slug: '',
  description: '',
  venue: '',
  startsAt: '',
  price: '0',
  quota: '50',
  holdMinutes: '15',
};

export default function NewEventPage({params}: PageProps<'/dashboard/[orgSlug]/events/new'>) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Memuat…</p>}>
      <NewEventContent params={params} />
    </Suspense>
  );
}

async function NewEventContent({params}: {params: Params}) {
  await io();
  const {orgSlug} = await params;
  const {org} = await requireOrg(orgSlug);
  if (!can(org.role, 'event:create')) redirect(`/dashboard/${orgSlug}/events`);

  return (
    <section className="max-w-xl space-y-4">
      <h2 className="text-lg font-semibold">Buat event</h2>
      <EventForm action={createEventAction.bind(null, orgSlug)} defaults={EMPTY} submitLabel="Simpan sebagai draft" />
    </section>
  );
}
