import Link from 'next/link';
import {notFound, redirect} from 'next/navigation';
import {Suspense} from 'react';
import {signOutAction} from '@/app/(auth)/actions';
import {Button} from '@/components/ui/button';
import {isAppError} from '@/lib/errors';
import {getMyOrgBySlug} from '@/server/services/orgs';
import {getContext} from '@/server/session';
import {io} from 'next/cache';

type Params = LayoutProps<'/dashboard/[orgSlug]'>['params'];

export default function OrgLayout({children, params}: LayoutProps<'/dashboard/[orgSlug]'>) {
  return (
    <Suspense fallback={<p className="p-6">Memuat…</p>}>
      <OrgShell params={params}>{children}</OrgShell>
    </Suspense>
  );
}

async function OrgShell({params, children}: {params: Params; children: React.ReactNode}) {
  await io();

  const {orgSlug} = await params;
  const ctx = await getContext();
  if (!ctx.user) redirect('/login');

  let org;
  try {
    org = await getMyOrgBySlug(ctx, orgSlug);
  } catch (err) {
    if (isAppError(err, 'NOT_FOUND')) notFound();
    throw err;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <div>
          <Link href={`/dashboard/${org.slug}`} className="text-xl font-semibold">
            {org.name}
          </Link>
          <p className="text-sm text-muted-foreground">
            {ctx.user.email} · peran: <strong>{org.role}</strong>
          </p>
        </div>
        <form action={signOutAction}>
          <Button variant="outline" type="submit">
            Keluar
          </Button>
        </form>
      </header>
      {children}
    </div>
  );
}
