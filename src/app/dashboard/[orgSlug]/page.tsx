// import {notFound, redirect} from 'next/navigation';
// import {connection} from 'next/server';
// import {Suspense} from 'react';
// import {signOutAction} from '@/app/(auth)/actions';
// import {Button} from '@/components/ui/button';
// import {isAppError} from '@/lib/errors';
// import {getMyOrgBySlug} from '@/server/services/orgs';
// import {getContext} from '@/server/session';

// type Params = Promise<{orgSlug: string}>;

// export default function OrgDashboardPage({params}: {params: Params}) {
//   return (
//     <Suspense fallback={<p className="p-6">Memuat…</p>}>
//       <OrgDashboard params={params} />
//     </Suspense>
//   );
// }

// async function OrgDashboard({params}: {params: Params}) {
//   await connection();

//   const {orgSlug} = await params;
//   const ctx = await getContext();
//   if (!ctx.user) redirect('/login');

//   let org;
//   try {
//     org = await getMyOrgBySlug(ctx, orgSlug);
//   } catch (err) {
//     if (isAppError(err, 'NOT_FOUND')) notFound();
//     throw err;
//   }

//   return (
//     <main className="mx-auto max-w-3xl space-y-6 p-6">
//       <header className="flex items-center justify-between">
//         <div>
//           <h1 className="text-2xl font-semibold">{org.name}</h1>
//           <p className="text-sm text-muted-foreground">
//             Masuk sebagai {ctx.user.email} · peran: <strong>{org.role}</strong>
//           </p>
//         </div>
//         <form action={signOutAction}>
//           <Button variant="outline" type="submit">
//             Keluar
//           </Button>
//         </form>
//       </header>
//       <p className="text-muted-foreground">Manajemen event menyusul di Fase 3.</p>
//     </main>
//   );
// }

import {redirect} from 'next/navigation';

export default async function OrgHomePage({params}: PageProps<'/dashboard/[orgSlug]'>) {
  const {orgSlug} = await params;
  redirect(`/dashboard/${orgSlug}/events`);
}
