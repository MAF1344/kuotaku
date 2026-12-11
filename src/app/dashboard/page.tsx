import Link from 'next/link';
import {redirect} from 'next/navigation';
import {Suspense} from 'react';
import {listMyOrganizations} from '@/server/services/orgs';
import {getContext} from '@/server/session';

export default function DashboardIndexPage() {
  return (
    <Suspense fallback={<p className="p-6">Memuat…</p>}>
      <OrgPicker />
    </Suspense>
  );
}

async function OrgPicker() {
  const ctx = await getContext();
  if (!ctx.user) redirect('/login');

  const orgs = await listMyOrganizations(ctx);
  if (orgs.length === 0) redirect('/onboarding');
  if (orgs.length === 1) redirect(`/dashboard/${orgs[0].slug}`);

  return (
    <main className="mx-auto max-w-md space-y-4 p-6 pt-24">
      <h1 className="text-2xl font-semibold">Pilih organisasi</h1>
      <ul className="space-y-2">
        {orgs.map((org) => (
          <li key={org.id}>
            <Link href={`/dashboard/${org.slug}`} className="underline">
              {org.name}
            </Link>{' '}
            <span className="text-sm text-muted-foreground">({org.role})</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
