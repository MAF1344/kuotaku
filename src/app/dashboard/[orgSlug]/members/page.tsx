import {io} from 'next/cache';
import {notFound} from 'next/navigation';
import {Suspense} from 'react';
import {requireOrg} from '@/server/org-page';
import {listMembers} from '@/server/services/orgs';
import {addMemberAction, changeRoleAction, removeMemberAction} from './actions';
import {AddMemberForm, RemoveButton, RoleForm} from './member-forms';

type Props = PageProps<'/dashboard/[orgSlug]/members'>;

export default function MembersPage({params}: Props) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Memuat…</p>}>
      <MembersContent params={params} />
    </Suspense>
  );
}

async function MembersContent({params}: {params: Props['params']}) {
  await io();
  const {orgSlug} = await params;
  const {ctx, org} = await requireOrg(orgSlug);
  if (org.role !== 'owner') notFound();

  const members = await listMembers(ctx, org.id);

  return (
    <section className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Anggota</h1>
      <AddMemberForm action={addMemberAction.bind(null, orgSlug)} />
      <ul className="divide-y rounded-lg border">
        {members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <span className="text-sm">{m.email}</span>
            <div className="flex items-center gap-2">
              <RoleForm action={changeRoleAction.bind(null, orgSlug, m.userId)} role={m.role} />
              <RemoveButton action={removeMemberAction.bind(null, orgSlug, m.userId)} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
