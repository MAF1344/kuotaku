import {io} from 'next/cache';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {Suspense} from 'react';
import {formatWib} from '@/lib/datetime';
import {isAppError} from '@/lib/errors';
import {getRegistrationByCode} from '@/server/services/registrations';
import {env} from '@/lib/env';
import {PayButton} from './pay-button';

type Props = PageProps<'/r/[code]'>;

const TITLE = {
  pending_payment: 'Menunggu pembayaran',
  confirmed: 'Pendaftaran terkonfirmasi',
  expired: 'Reservasi kedaluwarsa',
  cancelled: 'Pendaftaran dibatalkan',
  needs_refund: 'Pembayaranmu perlu ditangani manual',
} as const;

export default function RegistrationStatusPage({params}: Props) {
  return (
    <Suspense fallback={<p className="p-6 text-muted-foreground">Memuat…</p>}>
      <RegistrationStatusContent params={params} />
    </Suspense>
  );
}

async function RegistrationStatusContent({params}: {params: Props['params']}) {
  await io();
  const {code} = await params;

  let reg;
  try {
    reg = await getRegistrationByCode(code);
  } catch (err) {
    if (isAppError(err, 'NOT_FOUND')) notFound();
    throw err;
  }

  return (
    <main className="mx-auto max-w-xl space-y-4 p-6 pt-12">
      <p className="text-sm text-muted-foreground">{reg.eventTitle}</p>
      <h1 className="text-2xl font-semibold">{TITLE[reg.status]}</h1>
      <p>
        Atas nama <strong>{reg.name}</strong> · kode <span className="font-mono">{reg.code}</span>
      </p>

      {reg.status === 'pending_payment' && reg.reservedUntil && (
        <div className="space-y-4 rounded-lg border p-4">
          <p>
            Kursimu ditahan sampai <strong>{formatWib(reg.reservedUntil)}</strong>. Setelah itu kursi dilepas ke orang lain.
          </p>
          <PayButton code={reg.code} clientKey={env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY} snapUrl={`${env.MIDTRANS_API_URL}/snap/snap.js`} />
        </div>
      )}

      {reg.status === 'confirmed' && <p className="rounded-lg border p-4">Kursimu sudah aman.</p>}

      {(reg.status === 'expired' || reg.status === 'cancelled') && (
        <Link href={`/e/${reg.orgSlug}/${reg.eventSlug}`} className="underline">
          Daftar lagi
        </Link>
      )}
    </main>
  );
}
