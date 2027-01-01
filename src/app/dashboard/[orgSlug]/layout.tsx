import {io} from 'next/cache';
import Link from 'next/link';
import {Suspense} from 'react';
import {signOutAction} from '@/app/(auth)/actions';
import {Button} from '@/components/ui/button';
import {requireOrg} from '@/server/org-page';

type Params = LayoutProps<'/dashboard/[orgSlug]'>['params'];

export default function OrgLayout({children, params}: LayoutProps<'/dashboard/[orgSlug]'>) {
  return (
    <Suspense fallback={<p className="p-6">Memuat…</p>}>
      <OrgShell params={params}>{children}</OrgShell>
    </Suspense>
  );
}

async function OrgShell({params, children}: {params: Params; children: React.ReactNode}) {
  await io(); // semua yang di bawah ini baru jalan saat ada request sungguhan

  const {orgSlug} = await params;
  const {user, org} = await requireOrg(orgSlug);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <div>
          <Link href={`/dashboard/${org.slug}`} className="text-xl font-semibold">
            {org.name}
          </Link>
          <p className="text-sm text-muted-foreground">
            {user.email} · peran: <strong>{org.role}</strong>
          </p>
        </div>
        <form action={signOutAction}>
          <Button variant="outline" type="submit">
            Keluar
          </Button>
        </form>
      </header>
      <nav className="flex gap-4 border-b pb-2 text-sm">
        <Link href={`/dashboard/${org.slug}/events`} className="font-medium hover:underline">
          Event
        </Link>
        <Link href={`/dashboard/${org.slug}/checkin`} className="font-medium hover:underline">
          Check-in
        </Link>
        {org.role === 'owner' && (
          <Link href={`/dashboard/${org.slug}/members`} className="font-medium hover:underline">
            Anggota
          </Link>
        )}
      </nav>
      {children}
    </div>
  );
}
