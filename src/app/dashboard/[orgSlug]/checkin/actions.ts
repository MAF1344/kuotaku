'use server';

import {redirect} from 'next/navigation';
import {formatWib} from '@/lib/datetime';
import {isAppError} from '@/lib/errors';
import {checkinTicket} from '@/server/services/tickets';
import {getContext} from '@/server/session';

export type CheckinFormState = {
  status?: 'checked_in' | 'already_checked_in' | 'error';
  message?: string;
  ticketCode?: string;
  attendeeName?: string;
  eventTitle?: string;
  checkedInAtWib?: string;
};

export async function checkinTicketAction(_prev: CheckinFormState, formData: FormData): Promise<CheckinFormState> {
  const ctx = await getContext();
  const rawCode = formData.get('ticketCode');
  const code = typeof rawCode === 'string' ? rawCode : '';

  try {
    const res = await checkinTicket(ctx, code);
    const checkedInAtWib = formatWib(res.checkedInAt);
    return {
      status: res.result,
      ticketCode: res.ticketCode,
      attendeeName: res.attendeeName,
      eventTitle: res.eventTitle,
      checkedInAtWib,
      message:
        res.result === 'checked_in'
          ? `Check-in berhasil untuk ${res.attendeeName}.`
          : `Tiket ini sudah check-in sebelumnya pada ${checkedInAtWib}.`,
    };
  } catch (err) {
    if (isAppError(err, 'UNAUTHENTICATED')) redirect('/login');
    if (isAppError(err)) {
      return {status: 'error', message: err.message};
    }
    throw err;
  }
}
