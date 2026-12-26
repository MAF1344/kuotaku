import {io} from 'next/cache';
import {Suspense} from 'react';
import {requireOrg} from '@/server/org-page';
import {CheckinForm} from './checkin-form';

type Props = PageProps<'/dashboard/[orgSlug]/checkin'>;

export default function CheckinPage({params}: Props) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Memuat…</p>}>
      <CheckinContent params={params} />
    </Suspense>
  );
}

async function CheckinContent({params}: {params: Props['params']}) {
  await io();
  const {orgSlug} = await params;
  await requireOrg(orgSlug);

  return (
    <section className="max-w-lg space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Check-in Tiket</h1>
        <p className="text-sm text-muted-foreground">Masukkan kode tiket peserta untuk mencatat kehadiran.</p>
      </div>
      <CheckinForm />
    </section>
  );
}
