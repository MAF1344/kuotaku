'use client';

import {useActionState} from 'react';
import {Button} from '@/components/ui/button';
import type {ActionState} from './actions';

type Props = {
  action: () => Promise<ActionState>;
  label: string;
  variant?: 'default' | 'outline';
};

export function ActionButton({action, label, variant = 'default'}: Props) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <Button type="submit" size="sm" variant={variant} disabled={pending}>
        {pending ? '…' : label}
      </Button>
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
