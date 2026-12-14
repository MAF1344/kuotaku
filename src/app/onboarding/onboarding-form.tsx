'use client';

import {useActionState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {createOrgAction} from './actions';

export function OnboardingForm() {
  const [state, formAction, pending] = useActionState(createOrgAction, {});

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">Nama organisasi</Label>
        <Input id="name" name="name" placeholder="Komunitas Ngoding Bareng" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="slug">Slug (untuk URL)</Label>
        <Input id="slug" name="slug" placeholder="ngoding-bareng" required />
        <p className="text-xs text-muted-foreground">Huruf kecil, angka, dan tanda hubung. Contoh URL event: /e/ngoding-bareng/nama-event</p>
      </div>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? 'Membuat…' : 'Buat organisasi'}
      </Button>
    </form>
  );
}
