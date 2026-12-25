'use client';

import {useActionState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {checkinTicketAction, type CheckinFormState} from './actions';

const initialState: CheckinFormState = {};

export function CheckinForm() {
  const [state, formAction, pending] = useActionState(checkinTicketAction, initialState);

  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-4 rounded-lg border p-4">
        <div className="space-y-2">
          <Label htmlFor="ticketCode">Kode Tiket</Label>
          <Input
            id="ticketCode"
            name="ticketCode"
            placeholder="T-XXXXXXXXXXXX"
            autoComplete="off"
            autoCapitalize="characters"
            required
            className="font-mono uppercase"
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Memproses…' : 'Check-in'}
        </Button>
      </form>

      {state.status === 'checked_in' && (
        <div className="space-y-1 rounded-lg border border-green-600/30 bg-green-50 p-4 text-sm text-green-900 dark:bg-green-950/30 dark:text-green-200">
          <p className="font-semibold">{state.message}</p>
          <p>
            {state.eventTitle} · <span className="font-mono">{state.ticketCode}</span> · {state.checkedInAtWib}
          </p>
        </div>
      )}

      {state.status === 'already_checked_in' && (
        <div className="space-y-1 rounded-lg border border-amber-600/30 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-semibold">{state.message}</p>
          <p>
            {state.attendeeName} · {state.eventTitle} · <span className="font-mono">{state.ticketCode}</span>
          </p>
        </div>
      )}

      {state.status === 'error' && (
        <div className="rounded-lg border border-red-600/30 bg-red-50 p-4 text-sm text-red-900 dark:bg-red-950/30 dark:text-red-200">
          {state.message}
        </div>
      )}
    </div>
  );
}
