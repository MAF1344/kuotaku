import Link from 'next/link';
import {Badge} from '@/components/ui/badge';
import {buttonVariants} from '@/components/ui/button';
import {formatWib} from '@/lib/datetime';
import {can} from '@/server/authz';
import {requireOrg} from '@/server/org-page';
import {listEvents} from '@/server/services/events';
import {ActionButton} from './action-button';
import {closeEventAction, publishEventAction} from './actions';
import {io} from 'next/cache';
import {Suspense} from 'react';

const STATUS_LABEL = {
  draft: 'Draft',
  published: 'Dipublikasikan',
  closed: 'Ditutup',
} as const;

type Params = PageProps<'/dashboard/[orgSlug]/events'>['params'];

export default function EventsPage({params}: PageProps<'/dashboard/[orgSlug]/events'>) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Memuat…</p>}>
      <EventsContent params={params} />
    </Suspense>
  );
}

async function EventsContent({params}: {params: Params}) {
  await io();
  const {orgSlug} = await params;
  const {ctx, org} = await requireOrg(orgSlug);
  const list = await listEvents(ctx, org.id);

  const canCreate = can(org.role, 'event:create');
  const canEdit = can(org.role, 'event:update');
  const canPublish = can(org.role, 'event:publish');

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Event</h2>
        {canCreate && (
          <Link href={`/dashboard/${orgSlug}/events/new`} className={buttonVariants()}>
            Buat event
          </Link>
        )}
      </div>

      {list.length === 0 ? (
        <p className="text-muted-foreground">Belum ada event.</p>
      ) : (
        <ul className="space-y-3">
          {list.map((ev) => (
            <li key={ev.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{ev.title}</span>
                  <Badge variant={ev.status === 'published' ? 'default' : 'secondary'}>{STATUS_LABEL[ev.status]}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  {formatWib(ev.startsAt)} · {ev.price === 0 ? 'Gratis' : `Rp ${ev.price.toLocaleString('id-ID')}`} · terisi {ev.reservedCount}/{ev.quota}
                </p>
              </div>

              <div className="flex items-start gap-2">
                <Link href={`/dashboard/${orgSlug}/events/${ev.id}/registrations`} className={buttonVariants({variant: 'outline', size: 'sm'})}>
                  Pendaftar
                </Link>
                {canEdit && (
                  <Link href={`/dashboard/${orgSlug}/events/${ev.id}`} className={buttonVariants({variant: 'outline', size: 'sm'})}>
                    Edit
                  </Link>
                )}
                {canPublish && ev.status === 'draft' && <ActionButton action={publishEventAction.bind(null, orgSlug, ev.id)} label="Publikasikan" />}
                {canPublish && ev.status === 'published' && <ActionButton action={closeEventAction.bind(null, orgSlug, ev.id)} label="Tutup" variant="outline" />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
