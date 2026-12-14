import {io} from 'next/cache';
import {notFound} from 'next/navigation';
import {Suspense} from 'react';
import {formatWib} from '@/lib/datetime';
import {isAppError} from '@/lib/errors';
import {getPublicEvent} from '@/server/services/events';
import {RegisterForm} from './register-form';

type Props = PageProps<'/e/[orgSlug]/[eventSlug]'>;

export default function PublicEventPage({params}: Props) {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Memuat…</p>}>
      <PublicEventContent params={params} />
    </Suspense>
  );
}

async function PublicEventContent({params}: {params: Props['params']}) {
  await io();
  const {orgSlug, eventSlug} = await params;

  let ev;
  try {
    ev = await getPublicEvent(orgSlug, eventSlug);
  } catch (err) {
    if (isAppError(err, 'NOT_FOUND')) notFound();
    throw err;
  }

  const remaining = Math.max(ev.quota - ev.reservedCount, 0);

  return (
    <main className="mx-auto max-w-xl space-y-6 p-6 pt-12">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">{ev.orgName}</p>
        <h1 className="text-2xl font-semibold">{ev.title}</h1>
      </header>

      <dl className="space-y-1 text-sm">
        <div>
          <dt className="inline font-medium">Waktu: </dt>
          <dd className="inline">{formatWib(ev.startsAt)}</dd>
        </div>
        {ev.venue && (
          <div>
            <dt className="inline font-medium">Lokasi: </dt>
            <dd className="inline">{ev.venue}</dd>
          </div>
        )}
        <div>
          <dt className="inline font-medium">Harga: </dt>
          <dd className="inline">{ev.price === 0 ? 'Gratis' : `Rp ${ev.price.toLocaleString('id-ID')}`}</dd>
        </div>
        <div>
          <dt className="inline font-medium">Sisa kuota: </dt>
          <dd className="inline">
            {remaining} dari {ev.quota}
          </dd>
        </div>
      </dl>

      {ev.description && <p className="whitespace-pre-line">{ev.description}</p>}

      {ev.status === 'closed' ? <p className="rounded-lg border p-4 text-muted-foreground">Pendaftaran untuk event ini sudah ditutup.</p> : <RegisterForm eventId={ev.id} initiallyFull={remaining === 0} />}
    </main>
  );
}
