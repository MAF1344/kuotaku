'use client';

import {useActionState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import type {MemberFormState} from './actions';

type Action = (state: MemberFormState, formData: FormData) => Promise<MemberFormState>;

const selectClass = 'h-8 rounded-lg border bg-background px-2 text-sm';

export function AddMemberForm({action}: {action: Action}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-3 rounded-lg border p-4">
      <div className="space-y-2">
        <Label htmlFor="email">Email user terdaftar</Label>
        <Input id="email" name="email" type="email" required />
      </div>
      <div className="flex items-center gap-2">
        <select name="role" defaultValue="staff" aria-label="Peran" className={selectClass}>
          <option value="admin">admin</option>
          <option value="staff">staff</option>
        </select>
        <Button type="submit" disabled={pending}>
          {pending ? 'Menambahkan…' : 'Tambah anggota'}
        </Button>
      </div>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}

export function RoleForm({action, role}: {action: Action; role: string}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="flex items-center gap-2">
      <select key={role} name="role" defaultValue={role} aria-label="Peran" className={selectClass}>
        <option value="owner">owner</option>
        <option value="admin">admin</option>
        <option value="staff">staff</option>
      </select>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        Simpan
      </Button>
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}

export function RemoveButton({action}: {action: () => Promise<MemberFormState>}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="flex items-center gap-2">
      <Button type="submit" size="sm" variant="destructive" disabled={pending}>
        Hapus
      </Button>
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
