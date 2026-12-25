import {io} from 'next/cache';
import {notFound} from 'next/navigation';
import {Suspense} from 'react';
import QRCode from 'qrcode';
import {Badge} from '@/components/ui/badge';
import {formatWib} from '@/lib/datetime';
import {env} from '@/lib/env';
import {isAppError} from '@/lib/errors';
import {getTicketByCode} from '@/server/services/tickets';

type Props = PageProps<'/t/[code]'>;

export default function TicketPage({params}: Props) {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Memuat tiket…</p>}>
      <TicketContent params={params} />
    </Suspense>
  );
}

async function TicketContent({params}: {params: Props['params']}) {
  await io();
  const {code} = await params;

  let ticket;
  try {
    ticket = await getTicketByCode(code);
  } catch (err) {
    if (isAppError(err, 'NOT_FOUND')) notFound();
    throw err;
  }

  const baseUrl = env.APP_URL.replace(/\/+$/, '');
  const qrPayload = `${baseUrl}/t/${encodeURIComponent(ticket.code)}`;
  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    margin: 1,
    width: 240,
    errorCorrectionLevel: 'M',
  });

  return (
    <main className="mx-auto max-w-md space-y-6 p-6 pt-12">
      <div className="space-y-2 rounded-xl border p-6 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm text-muted-foreground">{ticket.orgName}</p>
            <h1 className="text-2xl font-semibold">{ticket.eventTitle}</h1>
          </div>
          <Badge variant={ticket.checkedInAt ? 'secondary' : 'default'}>
            {ticket.checkedInAt ? 'Sudah check-in' : 'Aktif'}
          </Badge>
        </div>

        <div className="flex justify-center py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrDataUrl}
            alt={`QR code tiket ${ticket.code}`}
            width={240}
            height={240}
            className="rounded-lg border bg-white p-2"
          />
        </div>

        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Kode Tiket</dt>
            <dd className="font-mono font-semibold">{ticket.code}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Nama Peserta</dt>
            <dd className="font-medium">{ticket.attendeeName}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Waktu</dt>
            <dd>{formatWib(ticket.startsAt)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Lokasi</dt>
            <dd>{ticket.venue ?? 'TBA'}</dd>
          </div>
          {ticket.checkedInAt && (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Waktu Check-in</dt>
              <dd>{formatWib(ticket.checkedInAt)}</dd>
            </div>
          )}
        </dl>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Tunjukkan QR atau kode tiket ini kepada panitia saat registrasi ulang.
      </p>
    </main>
  );
}
