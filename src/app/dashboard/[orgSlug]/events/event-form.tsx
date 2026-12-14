'use client';

import {useActionState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import type {EventFormState} from './actions';

export type EventDefaults = {
  title: string;
  slug: string;
  description: string;
  venue: string;
  startsAt: string; // "YYYY-MM-DDTHH:mm" (WIB)
  price: string;
  quota: string;
  holdMinutes: string;
};

type Props = {
  action: (state: EventFormState, formData: FormData) => Promise<EventFormState>;
  defaults: EventDefaults;
  submitLabel: string;
  slugLocked?: boolean;
  priceLocked?: boolean;
};

export function EventForm({action, defaults, submitLabel, slugLocked = false, priceLocked = false}: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const v = {...defaults, ...state.values};

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="title">Judul</Label>
        <Input id="title" name="title" defaultValue={v.title} required minLength={3} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="slug">Slug (untuk URL)</Label>
        <Input id="slug" name="slug" defaultValue={v.slug} readOnly={slugLocked} required />
        {slugLocked && <p className="text-xs text-muted-foreground">Slug dikunci karena event sudah dipublikasikan (link publik tidak boleh berubah).</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Deskripsi</Label>
        <Textarea id="description" name="description" defaultValue={v.description} rows={4} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="venue">Lokasi</Label>
        <Input id="venue" name="venue" defaultValue={v.venue} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="startsAt">Waktu mulai (WIB)</Label>
        <Input id="startsAt" name="startsAt" type="datetime-local" defaultValue={v.startsAt} required />
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label htmlFor="price">Harga (Rp)</Label>
          <Input id="price" name="price" type="number" min={0} defaultValue={v.price} readOnly={priceLocked} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="quota">Kuota</Label>
          <Input id="quota" name="quota" type="number" min={1} defaultValue={v.quota} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="holdMinutes">Tahan kursi (menit)</Label>
          <Input id="holdMinutes" name="holdMinutes" type="number" min={5} max={180} defaultValue={v.holdMinutes} required />
        </div>
      </div>
      {priceLocked && <p className="text-xs text-muted-foreground">Harga dikunci karena sudah ada pendaftar.</p>}

      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? 'Menyimpan…' : submitLabel}
      </Button>
    </form>
  );
}
