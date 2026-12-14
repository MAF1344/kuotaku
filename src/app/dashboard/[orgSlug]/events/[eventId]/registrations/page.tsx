import {io} from 'next/cache';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {Suspense} from 'react';
import {Badge} from '@/components/ui/badge';
import {buttonVariants} from '@/components/ui/button';
import {registrationStatus} from '@/db/schema';
import {formatWib} from '@/lib/datetime';
import {isAppError} from '@/lib/errors';
import {can} from '@/server/authz';
import {requireOrg} from '@/server/org-page';
import {getEvent} from '@/server/services/events';
import {listRegistrations} from '@/server/services/registrations';

type Props = PageProps<'/dashboard/[orgSlug]/events/[eventId]/registrations'>;

const STATUS_LABEL: Record<(typeof registrationStatus.enumValues)[number], string> = {
  pending_payment: 'Menunggu bayar',
  confirmed: 'Terkonfirmasi',
  expired: 'Kedaluwarsa',
  cancelled: 'Dibatalkan',
  needs_refund: 'Perlu refund',
};

export default function RegistrationsPage({params, searchParams}: Props) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Memuat…</p>}>
      <RegistrationsContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function RegistrationsContent({params, searchParams}: {params: Props['params']; searchParams: Props['searchParams']}) {
  await io();
  const {orgSlug, eventId} = await params;
  const sp = await searchParams;
  const rawStatus = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const status = registrationStatus.enumValues.find((s) => s === rawStatus); // nilai asing diabaikan

  const {ctx, org} = await requireOrg(orgSlug);

  let event;
  try {
    event = await getEvent(ctx, eventId);
  } catch (err) {
    if (isAppError(err, 'NOT_FOUND')) notFound();
    throw err;
  }
  if (event.orgId !== org.id) notFound();

  const rows = await listRegistrations(ctx, event.id, {status});
  const base = `/dashboard/${orgSlug}/events/${event.id}/registrations`;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/dashboard/${orgSlug}/events`} className="text-sm text-muted-foreground hover:underline">
            ← Semua event
          </Link>
          <h2 className="text-lg font-semibold">Pendaftar: {event.title}</h2>
          <p className="text-sm text-muted-foreground">
            {rows.length} pendaftar · terisi {event.reservedCount}/{event.quota}
          </p>
        </div>
        {can(org.role, 'registration:export') && (
          // <a>, bukan <Link>: Link akan men-prefetch URL ini dan memicu unduhan di latar belakang
          <a href={`${base}/export`} className={buttonVariants({variant: 'outline', size: 'sm'})}>
            Ekspor CSV
          </a>
        )}
      </div>

      <nav className="flex flex-wrap gap-2">
        <Link href={base} className={buttonVariants({variant: status ? 'outline' : 'default', size: 'sm'})}>
          Semua
        </Link>
        {registrationStatus.enumValues.map((s) => (
          <Link key={s} href={`${base}?status=${s}`} className={buttonVariants({variant: status === s ? 'default' : 'outline', size: 'sm'})}>
            {STATUS_LABEL[s]}
          </Link>
        ))}
      </nav>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              {['Kode', 'Nama', 'Email', 'Status', 'Check-in', 'Mendaftar'].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                  Belum ada pendaftar.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="px-3 py-2 font-mono text-xs">{r.code}</td>
                <td className="px-3 py-2">{r.name}</td>
                <td className="px-3 py-2">{r.email}</td>
                <td className="px-3 py-2">
                  <Badge variant={r.status === 'confirmed' ? 'default' : 'secondary'}>{STATUS_LABEL[r.status]}</Badge>
                </td>
                <td className="px-3 py-2">{r.checkedInAt ? formatWib(r.checkedInAt) : '—'}</td>
                <td className="px-3 py-2">{formatWib(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
